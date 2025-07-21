import { Request, Response } from 'express';
import { speakAsPersona } from '../services/elevenlabs.service';
import TestRun from '../models/testrun.model';
import { checkTestRunWorkspaceAccess } from '../utils/permissions';
import TTSAudio from '../models/ttsAudio.model';
import { CloudinaryService } from '../services/cloudinary.service';
import crypto from 'crypto';
import axios from 'axios';
import { handleUnexpectedError } from '../utils/errors';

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

    const personaId = (run.persona as any)._id.toString();

    // Build hash of narration text – ensures uniqueness if summary changes
    const hash = crypto.createHash('sha1').update(narrationText).digest('hex');

    // Try cache first
    const existing = await TTSAudio.findOne({ testRun: id, persona: personaId, hash });
    if (existing) {
      try {
        const { data } = await axios.get(existing.url, { responseType: 'arraybuffer' });
        res.set({ 'Content-Type': 'audio/mpeg', 'X-Cache': 'HIT' });
        return res.send(Buffer.from(data));
      } catch (err) {
        console.warn('Cached audio fetch failed, regenerating...', err);
        // continue to regenerate
      }
    }

    // Generate / fetch TTS
    const audioBuffer = await speakAsPersona({ personaId, text: narrationText });

    // Upload to Cloudinary for future cache usage
    try {
      const filename = `${personaId}-${id}-${Date.now()}`;
      const url = await CloudinaryService.uploadAudioBuffer(audioBuffer, filename, 'mp3');
      await TTSAudio.create({ testRun: id, persona: personaId, hash, url });
    } catch (uploadErr) {
      console.error('Failed to cache TTS audio:', uploadErr);
    }

    res.set({ 'Content-Type': 'audio/mpeg', 'X-Cache': 'MISS' });
    res.send(audioBuffer);
  } catch (err) {
    console.error('TTS generation error:', err);
    handleUnexpectedError(res, err, 'Failed to generate narration');
  }
}; 