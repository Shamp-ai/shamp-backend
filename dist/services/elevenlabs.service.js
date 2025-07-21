"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensurePersonaVoice = ensurePersonaVoice;
exports.generateTTS = generateTTS;
exports.speakAsPersona = speakAsPersona;
exports.deleteVoice = deleteVoice;
const axios_1 = __importDefault(require("axios"));
const crypto_1 = __importDefault(require("crypto"));
const voiceDesign_prompts_1 = require("../prompts/voiceDesign.prompts");
const persona_model_1 = __importDefault(require("../models/persona.model"));
/**
 * ElevenLabs API wrapper – handles persona-specific voice creation and
 * text-to-speech generation.
 *
 * Environment variables required:
 *   ELEVENLABS_API_KEY – your ElevenLabs secret key
 */
const ELEVEN_API_KEY = process.env.ELEVENLABS_API_KEY || process.env.ELEVENLABS_APIKEY || process.env.ELEVEN_API_KEY;
if (!ELEVEN_API_KEY) {
    throw new Error('ELEVENLABS_API_KEY env variable is required');
}
const BASE_URL = 'https://api.elevenlabs.io/v1';
function headers(json = true) {
    return {
        'xi-api-key': ELEVEN_API_KEY,
        ...(json ? { 'Content-Type': 'application/json' } : {}),
    };
}
// ------------------------- Helpers ----------------------------------------
/**
 * Build a natural-language description ElevenLabs uses to design a brand-new
 * synthetic voice based on persona fields.
 */
function buildVoiceDescription(persona) {
    const parts = [];
    if (persona.gender)
        parts.push(String(persona.gender));
    // Rough age guess – fallback to "adult"
    parts.push('adult');
    // Traits or background keywords
    const traitText = (() => {
        if (!persona.traits)
            return '';
        if (typeof persona.traits === 'string')
            return persona.traits;
        if (Array.isArray(persona.traits))
            return persona.traits.join(', ');
        if (typeof persona.traits === 'object')
            return Object.values(persona.traits).join(', ');
        return '';
    })();
    if (traitText)
        parts.push(traitText);
    if (persona.background)
        parts.push(persona.background);
    return parts.join('; ');
}
// ---------------------- Voice Management ----------------------------------
/**
 * Ensure the persona has an ElevenLabs voice.  If the persona already stores a
 * voiceId we assume it is valid.  Otherwise we call the Voice Design endpoint
 * to generate one and persist it to the persona document.
 */
async function ensurePersonaVoice(personaId) {
    const persona = await persona_model_1.default.findById(personaId);
    if (!persona)
        throw new Error('Persona not found');
    const description = (0, voiceDesign_prompts_1.buildVoiceDesignDescription)(persona);
    const voiceDescription = description.length < 20 ? `${persona.name}; ${description}` : description;
    // Compute deterministic hash of the voice description so we can detect profile edits
    const currentHash = crypto_1.default.createHash('sha1').update(voiceDescription).digest('hex');
    // If persona already has a voice AND hash matches, reuse
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    if (persona.elevenLabsVoiceId && persona.elevenLabsVoiceHash === currentHash) {
        // @ts-ignore
        return persona.elevenLabsVoiceId;
    }
    const payload = {
        voice_description: voiceDescription,
        auto_generate_text: true, // rely on ElevenLabs to generate sample text
    };
    let voiceId;
    try {
        // ElevenLabs Text-to-Voice design endpoint (see: https://elevenlabs.io/docs/api-reference/text-to-voice/design)
        const { data: designData } = await axios_1.default.post(`${BASE_URL}/text-to-voice/design`, payload, {
            headers: headers(),
        });
        const generatedVoiceId = designData?.previews?.[2]?.generated_voice_id || designData?.generated_voice_id;
        if (!generatedVoiceId)
            throw new Error('ElevenLabs did not return generated_voice_id');
        // Second step: create a permanent voice from the preview so we can reuse it with TTS
        const createPayload = {
            voice_name: persona.name?.slice(0, 100) || 'Persona Voice',
            voice_description: voiceDescription.padEnd(20, ' '), // must be at least 20 chars
            generated_voice_id: generatedVoiceId,
        };
        const { data: createData } = await axios_1.default.post(`${BASE_URL}/text-to-voice`, createPayload, {
            headers: headers(),
        });
        voiceId = createData?.voice_id;
    }
    catch (err) {
        console.error('ElevenLabs voice creation failed:', err);
        throw err;
    }
    if (!voiceId)
        throw new Error('ElevenLabs did not return voice_id');
    // Persist
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    persona.elevenLabsVoiceId = voiceId;
    // @ts-ignore
    persona.elevenLabsVoiceHash = currentHash;
    await persona.save();
    return voiceId;
}
/**
 * Generate / stream TTS audio for the given text and ElevenLabs voice.
 * Returns a Buffer containing the audio.
 */
async function generateTTS({ text, voiceId, format = 'mp3', stability = 0.46, similarity_boost = 0.8, style = 0.35, modelId = 'eleven_multilingual_v2', }) {
    const url = `${BASE_URL}/text-to-speech/${voiceId}`;
    const body = {
        text,
        model_id: modelId,
        voice_settings: {
            stability,
            similarity_boost,
            style,
            use_speaker_boost: true,
        },
        output_format: format,
    };
    const response = await axios_1.default.post(url, body, {
        headers: headers(),
        responseType: 'arraybuffer',
    });
    return Buffer.from(response.data);
}
// ----------------------- High-level helper ---------------------------------
/**
 * Complete helper: given a personaId + text, ensure voice exists and return
 * audio Buffer.  In the future we can add caching here.
 */
async function speakAsPersona({ personaId, text }) {
    // Pass the narration text to ensurePersonaVoice so ElevenLabs can design the voice using a real sample
    const voiceId = await ensurePersonaVoice(personaId);
    return await generateTTS({ text, voiceId });
}
// ----------------------- Voice deletion ---------------------------------
async function deleteVoice(voiceId) {
    if (!voiceId)
        return;
    try {
        await axios_1.default.delete(`${BASE_URL}/voices/${voiceId}`, { headers: headers(false) });
    }
    catch (err) {
        if (err?.response?.status !== 404) {
            console.warn('Failed to delete ElevenLabs voice', voiceId, err?.response?.status || err.message);
        }
    }
}
