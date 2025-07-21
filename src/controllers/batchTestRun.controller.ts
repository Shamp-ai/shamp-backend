import { Request, Response } from 'express';
import BatchTest from '../models/batchTest.model';
import { runBrowserUseTestRunCore } from './testrun.controller';
import TestRun from '../models/testrun.model';
import { pauseBrowserUseTask, resumeBrowserUseTask, stopBrowserUseTask } from '../services/browseruse.service';
import { analyzeBatchTestOutputs as analyzeBatchTestOutputsService } from '../services/analysis.service';
import { checkWorkspaceAccess } from '../utils/permissions';
import { checkPermission } from '../services/autumn.service';
import { handleUnexpectedError } from '../utils/errors';

export const startBatchTestRuns = async (req: Request, res: Response) => {
  try {
    const { batchTestId } = req.body;
    if (!batchTestId) {
      return res.status(400).json({ error: 'batchTestId is required.' });
    }
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }
    
    // Fetch BatchTest, project, batchPersona (with personas)
    const batchTest = await BatchTest.findById(batchTestId)
      .populate({ path: 'project', populate: { path: 'createdBy' } })
      .populate({ path: 'batchPersona', populate: { path: 'personas' } })
      .populate('testRuns');
    if (!batchTest) {
      return res.status(404).json({ error: 'BatchTest not found' });
    }
    
    // Workspace check first
    if ((batchTest as any).workspace && (batchTest as any).workspace.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const project = batchTest.project as any;
    const batchPersona = batchTest.batchPersona as any;
    if (!project || !batchPersona || !Array.isArray(batchPersona.personas)) {
      return res.status(400).json({ error: 'Invalid BatchTest: missing project or batchPersona.personas.' });
    }
    
    // Check if project creator is in the user's workspace
    const creator = project.createdBy as any;
    const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
    
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // For each persona, start a test run
    const testId = batchTest.test;
    if (!testId) {
      return res.status(400).json({ error: 'BatchTest does not have a test assigned.' });
    }
    const personaIds = batchPersona.personas.map((p: any) => p._id.toString());
    // Prevent starting a new execution if one is already in progress
    if (batchTest.status === 'running') {
      return res.status(409).json({ error: 'Batch test is already running.' });
    }
    const personasToRun = personaIds; // Always run for all personas in the batch persona

    // Mark batch test as running before spawning child runs
    batchTest.status = 'running';
    await batchTest.save();

    // Real-time notify clients that batch started
    const ioTop = req.app.get('io');
    if (ioTop) {
      ioTop.emit('batchTest:statusUpdated', { _id: batchTest._id, status: 'running', workspace: req.workspaceId });
    }

    const io = req.app.get('io');
    const testRunPromises = personasToRun.map((personaId: string) =>
      runBrowserUseTestRunCore({ testId: testId.toString(), userId: req.user._id.toString(), personaId, io })
    );
    const testRuns = await Promise.all(testRunPromises);
    const newRunIds = testRuns.map(tr => tr._id.toString());
    // Combine existing run IDs (objects may be populated docs) with new run IDs
    const normalizeId = (val: any) => {
      if (!val) return null;
      // If value is already a string (ObjectId hex), use as is
      if (typeof val === 'string') return val;
      // If it's a Mongoose ObjectId, convert to hex string
      if (val.toHexString && typeof val.toHexString === 'function') return val.toHexString();
      // If it's a populated document, use its _id field
      if (typeof val === 'object' && '_id' in val) {
        const inner = (val as any)._id;
        if (typeof inner === 'string') return inner;
        if (inner && inner.toHexString) return inner.toHexString();
      }
      // Fallback – stringify
      return String(val);
    };

    const combined = [
      ...((batchTest.testRuns || []).map(normalizeId).filter(Boolean) as string[]),
      ...testRuns.map(tr => tr._id.toString()),
    ];

    const uniqueStrIds = Array.from(new Set(combined));

    const { default: mongoose } = await import('mongoose');
    batchTest.testRuns = uniqueStrIds.map(id => new mongoose.Types.ObjectId(id)) as any;
    await batchTest.save();

    // Re-populate related refs (test, project, batchPersona) after save so
    // the document we emit includes rich objects, not just ids.
    await batchTest.populate(['test', 'project', 'batchPersona', 'testRuns']);

    // Emit real-time update so clients receive the new testRuns list and rich refs
    if (io) {
      const runIds = (batchTest.testRuns || []).map((id: any) =>
        typeof id === 'string' ? id : id.toString()
      );
      const payload: any = {
        ...(batchTest.toObject ? batchTest.toObject() : batchTest),
        testRuns: runIds,
        testruns: runIds, // backward-compat alias
      };
      io.emit('batchTest:updated', { ...payload, workspace: req.workspaceId });
    }

    // If new runs were spawned, kick off background aggregate analysis once they all finish
    if (testRuns.length > 0) {
      (async () => {
        try {
          let completed = false;
          while (!completed) {
            const fresh = await BatchTest.findById(batchTest._id).populate('testRuns');
            if (!fresh) break;
            const allDone = (fresh.testRuns as any[])
              .filter(tr => newRunIds.includes(tr._id.toString()))
              .every(tr => ['succeeded','failed','cancelled'].includes(tr.status));
            if (allDone) {
              completed = true;
              const latestAnalysis = await analyzeBatchTestOutputsService(String(fresh._id), newRunIds);
              // Mark batch test as completed
              fresh.status = 'completed';
              await fresh.save();

              // Notification for completion
              try {
                const { createBatchTestCompletedNotification } = await import('../utils/notifications');
                await createBatchTestCompletedNotification(String(fresh._id));
              } catch(err) {
                console.error('Failed to create batchTestCompleted notification', err);
              }

              // Send email notification for batch test completion
              try {
                const User = (await import('../models/user.model')).default;
                const { sendEmail } = await import('../services/resend.service');
                
                // Populate the batch test with test and batchPersona details for email
                await fresh.populate(['test', 'batchPersona']);
                const creator = await User.findById(fresh.createdBy);
                
                if (creator && creator.email) {
                  const FRONTEND_BASE_URL = process.env.FRONTEND_BASE_URL || 'http://localhost:3000';
                  const batchTestLink = `${FRONTEND_BASE_URL}/tests/batch/${fresh._id}`;
                  const batchTestName = (fresh.test as any)?.name || fresh._id;
                  const batchPersonaName = (fresh.batchPersona as any)?.name || 'Unknown';
                  
                  const subject = 'Batch test completed';
                  const html = `<p>Your batch test for <strong>${batchTestName}</strong> with persona batch <strong>${batchPersonaName}</strong> has completed.</p><p>Status: ${fresh.status}</p><p><a href="${batchTestLink}">View batch test details</a></p>`;
                  const text = `Your batch test for ${batchTestName} with persona batch ${batchPersonaName} has completed.\nStatus: ${fresh.status}\nView details: ${batchTestLink}`;
                  
                  await sendEmail({ to: creator.email, subject, html, text });
                }
              } catch (emailErr) {
                console.error('Failed to send batch test completed email:', emailErr);
              }

              const ioGlobal = (global as any).io || null;
              if (ioGlobal) {
                ioGlobal.emit('batchTest:analysisUpdated', { _id: fresh._id, latestAnalysis, workspace: req.workspaceId });
                ioGlobal.emit('batchTest:statusUpdated', { _id: fresh._id, status: 'completed', workspace: req.workspaceId });
              }
              break;
            }
            await new Promise(r=>setTimeout(r, 15000));
          }
        } catch {/* ignore errors in background */}
      })();
    }

    res.json(batchTest);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to start batch test runs');
  }
};

export const pauseBatchTestRuns = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }
    
    const batchTest = await BatchTest.findById(id)
      .populate({ path: 'project', populate: { path: 'createdBy' } })
      .populate('testRuns');
    if (!batchTest) {
      return res.status(404).json({ error: 'BatchTest not found' });
    }
    
    if ((batchTest as any).workspace && (batchTest as any).workspace.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Check if project creator is in the user's workspace
    const project = batchTest.project as any;
    const creator = project.createdBy as any;
    const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
    
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Pause all running testRuns
    const io = req.app.get('io');
    const affectedTestRuns = [];
    for (const testRunId of batchTest.testRuns) {
      const testRun = await TestRun.findById(testRunId);
      if (testRun && testRun.browserUseTaskId && testRun.status === 'running') {
        await pauseBrowserUseTask(testRun.browserUseTaskId);
        testRun.status = 'paused';
        await testRun.save();
        affectedTestRuns.push(testRun);
        if (io) io.emit('testRun:paused', { testRunId: testRun._id, workspace: req.workspaceId });
      }
    }
    // Update batch test status
    batchTest.status = 'paused';
    await batchTest.save();

    // Re-populate rich refs so clients receive names without a refresh
    await batchTest.populate(['test', 'project', 'batchPersona', 'testRuns']);

    if (io) {
      io.emit('batchTest:updated', { ...batchTest.toObject(), workspace: req.workspaceId });
      io.emit('batchTest:statusUpdated', { _id: batchTest._id, status: 'paused', workspace: req.workspaceId });
    }

    res.json({ success: true, testRuns: affectedTestRuns, batchTest });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to pause batch test runs');
  }
};

export const resumeBatchTestRuns = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }
    
    const batchTest = await BatchTest.findById(id)
      .populate({ path: 'project', populate: { path: 'createdBy' } })
      .populate('testRuns');
    if (!batchTest) {
      return res.status(404).json({ error: 'BatchTest not found' });
    }
    
    if ((batchTest as any).workspace && (batchTest as any).workspace.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Check if project creator is in the user's workspace
    const project = batchTest.project as any;
    const creator = project.createdBy as any;
    const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
    
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Resume all cancelled testRuns
    const io = req.app.get('io');
    const affectedTestRuns = [];
    for (const testRunId of batchTest.testRuns) {
      const testRun = await TestRun.findById(testRunId);
      if (testRun && testRun.browserUseTaskId && testRun.status === 'paused') {
        await resumeBrowserUseTask(testRun.browserUseTaskId);
        testRun.status = 'running';
        await testRun.save();
        affectedTestRuns.push(testRun);
        if (io) io.emit('testRun:resumed', { testRunId: testRun._id, workspace: req.workspaceId });
      }
    }
    // Update batch test status
    batchTest.status = 'running';
    await batchTest.save();

    await batchTest.populate(['test', 'project', 'batchPersona', 'testRuns']);

    if (io) {
      io.emit('batchTest:updated', { ...batchTest.toObject(), workspace: req.workspaceId });
      io.emit('batchTest:statusUpdated', { _id: batchTest._id, status: 'running', workspace: req.workspaceId });
    }

    res.json({ success: true, testRuns: affectedTestRuns, batchTest });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to resume batch test runs');
  }
};

export const stopBatchTestRuns = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }
    
    const batchTest = await BatchTest.findById(id)
      .populate({ path: 'project', populate: { path: 'createdBy' } })
      .populate('testRuns');
    if (!batchTest) {
      return res.status(404).json({ error: 'BatchTest not found' });
    }
    
    if ((batchTest as any).workspace && (batchTest as any).workspace.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Check if project creator is in the user's workspace
    const project = batchTest.project as any;
    const creator = project.createdBy as any;
    const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
    
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Stop all running or cancelled testRuns
    const io = req.app.get('io');
    const affectedTestRuns = [];
    for (const testRunId of batchTest.testRuns) {
      const testRun = await TestRun.findById(testRunId);
      if (testRun && testRun.browserUseTaskId && (testRun.status === 'running' || testRun.status === 'paused')) {
        await stopBrowserUseTask(testRun.browserUseTaskId);
        testRun.status = 'cancelled';
        testRun.finishedAt = new Date();
        await testRun.save();
        affectedTestRuns.push(testRun);
        if (io) io.emit('testRun:stopped', { testRunId: testRun._id, workspace: req.workspaceId });
      }
    }
    // Update batch test status
    batchTest.status = 'stopped';
    await batchTest.save();

    // Re-populate rich refs so clients retain names after stop
    await batchTest.populate(['test', 'project', 'batchPersona', 'testRuns']);

    if (io) {
      io.emit('batchTest:updated', { ...batchTest.toObject(), workspace: req.workspaceId });
      io.emit('batchTest:statusUpdated', { _id: batchTest._id, status: 'stopped', workspace: req.workspaceId });
    }

    res.json({ success: true, testRuns: affectedTestRuns, batchTest });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to stop batch test runs');
  }
}; 