import { Request, Response } from 'express';
import { speakAsPersona } from '../services/elevenlabs.service';
import TestRun from '../models/testrun.model';
import { checkTestRunWorkspaceAccess } from '../utils/permissions';

// Helper: extract narration text from browserUseOutput
function extractNarration(output?: string): string | null {
  if (!output) return null;
  const patterns = [
    /<narration>\s*([\s\S]*?)\s*<\/narration>/i,
    /&lt;narration&gt;\s*([\s\S]*?)\s*&lt;\/narration&gt;/i,
  ];
  for (const pat of patterns) {
    const m = output.match(pat);
    if (m && m[1]) return m[1].trim();
  }
  // Fallback: return full output if reasonably short (<5k chars)
  if (output.length <= 5000) return output.trim();
  return null;
}

export const generateRunNarration = async (req: Request, res: Response) => {
  try {
    const { id } = req.params; // test run id
    if (!id) return res.status(400).json({ error: 'Missing run id' });
    if (!req.user || !req.workspaceId) return res.status(401).json({ error: 'Not authenticated or workspace context missing' });

    // Access control
    const hasAccess = await checkTestRunWorkspaceAccess(id, req.workspaceId);
    if (!hasAccess) return res.status(403).json({ error: 'Forbidden' });

    const run = await TestRun.findById(id).populate('persona');
    if (!run) return res.status(404).json({ error: 'Test run not found' });
    if (!run.persona) return res.status(400).json({ error: 'Test run has no persona' });

    const narrationText = extractNarration(run.browserUseOutput);
    if (!narrationText) return res.status(404).json({ error: 'Narration not found in test run output' });

    // Generate / fetch TTS
    const audioBuffer = await speakAsPersona({ personaId: (run.persona as any)._id.toString(), text: narrationText });

    res.set({ 'Content-Type': 'audio/mpeg' });
    res.send(audioBuffer);
  } catch (err) {
    console.error('TTS generation error:', err);
    res.status(500).json({ error: (err as Error).message });
  }
}; 