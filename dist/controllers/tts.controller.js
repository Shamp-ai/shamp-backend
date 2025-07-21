"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateRunNarration = void 0;
const elevenlabs_service_1 = require("../services/elevenlabs.service");
const testrun_model_1 = __importDefault(require("../models/testrun.model"));
const permissions_1 = require("../utils/permissions");
const ttsAudio_model_1 = __importDefault(require("../models/ttsAudio.model"));
const cloudinary_service_1 = require("../services/cloudinary.service");
const crypto_1 = __importDefault(require("crypto"));
const axios_1 = __importDefault(require("axios"));
const errors_1 = require("../utils/errors");
// Helper: extract narration text from browserUseOutput
function extractNarration(output) {
    if (!output)
        return null;
    const patterns = [
        /<narration>\s*([\s\S]*?)\s*<\/narration>/i,
        /&lt;narration&gt;\s*([\s\S]*?)\s*&lt;\/narration&gt;/i,
    ];
    for (const pat of patterns) {
        const m = output.match(pat);
        if (m && m[1])
            return m[1].trim();
    }
    // Fallback: return full output if reasonably short (<5k chars)
    if (output.length <= 5000)
        return output.trim();
    return null;
}
const generateRunNarration = async (req, res) => {
    try {
        const { id } = req.params; // test run id
        if (!id)
            return res.status(400).json({ error: 'Missing run id' });
        if (!req.user || !req.workspaceId)
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        // Access control
        const hasAccess = await (0, permissions_1.checkTestRunWorkspaceAccess)(id, req.workspaceId);
        if (!hasAccess)
            return res.status(403).json({ error: 'Forbidden' });
        const run = await testrun_model_1.default.findById(id).populate('persona');
        if (!run)
            return res.status(404).json({ error: 'Test run not found' });
        if (!run.persona)
            return res.status(400).json({ error: 'Test run has no persona' });
        const narrationText = extractNarration(run.browserUseOutput);
        if (!narrationText)
            return res.status(404).json({ error: 'Narration not found in test run output' });
        const personaId = run.persona._id.toString();
        // Build hash of narration text – ensures uniqueness if summary changes
        const hash = crypto_1.default.createHash('sha1').update(narrationText).digest('hex');
        // Try cache first
        const existing = await ttsAudio_model_1.default.findOne({ testRun: id, persona: personaId, hash });
        if (existing) {
            try {
                const { data } = await axios_1.default.get(existing.url, { responseType: 'arraybuffer' });
                res.set({ 'Content-Type': 'audio/mpeg', 'X-Cache': 'HIT' });
                return res.send(Buffer.from(data));
            }
            catch (err) {
                console.warn('Cached audio fetch failed, regenerating...', err);
                // continue to regenerate
            }
        }
        // Generate / fetch TTS
        const audioBuffer = await (0, elevenlabs_service_1.speakAsPersona)({ personaId, text: narrationText });
        // Upload to Cloudinary for future cache usage
        try {
            const filename = `${personaId}-${id}-${Date.now()}`;
            const url = await cloudinary_service_1.CloudinaryService.uploadAudioBuffer(audioBuffer, filename, 'mp3');
            await ttsAudio_model_1.default.create({ testRun: id, persona: personaId, hash, url });
        }
        catch (uploadErr) {
            console.error('Failed to cache TTS audio:', uploadErr);
        }
        res.set({ 'Content-Type': 'audio/mpeg', 'X-Cache': 'MISS' });
        res.send(audioBuffer);
    }
    catch (err) {
        console.error('TTS generation error:', err);
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to generate narration');
    }
};
exports.generateRunNarration = generateRunNarration;
