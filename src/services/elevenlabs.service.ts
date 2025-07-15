import axios from 'axios';
import crypto from 'crypto';
import { buildVoiceDesignDescription } from '../prompts/voiceDesign.prompts';
import Persona from '../models/persona.model';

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
  } as Record<string, string>;
}

// ------------------------- Helpers ----------------------------------------

/**
 * Build a natural-language description ElevenLabs uses to design a brand-new
 * synthetic voice based on persona fields.
 */
function buildVoiceDescription(persona: any) {
  const parts: string[] = [];
  if (persona.gender) parts.push(String(persona.gender));
  // Rough age guess – fallback to "adult"
  parts.push('adult');
  // Traits or background keywords
  const traitText = (() => {
    if (!persona.traits) return '';
    if (typeof persona.traits === 'string') return persona.traits;
    if (Array.isArray(persona.traits)) return persona.traits.join(', ');
    if (typeof persona.traits === 'object') return Object.values(persona.traits).join(', ');
    return '';
  })();
  if (traitText) parts.push(traitText);
  if (persona.background) parts.push(persona.background);
  return parts.join('; ');
}

// ---------------------- Voice Management ----------------------------------

/**
 * Ensure the persona has an ElevenLabs voice.  If the persona already stores a
 * voiceId we assume it is valid.  Otherwise we call the Voice Design endpoint
 * to generate one and persist it to the persona document.
 */
export async function ensurePersonaVoice(personaId: string, sampleText?: string) {
  const persona = await Persona.findById(personaId);
  if (!persona) throw new Error('Persona not found');

  const description = buildVoiceDesignDescription(persona as any);
  const voiceDescription = description.length < 20 ? `${persona.name}; ${description}` : description;

  // Compute deterministic hash of the voice description so we can detect profile edits
  const currentHash = crypto.createHash('sha1').update(voiceDescription).digest('hex');

  // If persona already has a voice AND hash matches, reuse
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  if (persona.elevenLabsVoiceId && persona.elevenLabsVoiceHash === currentHash) {
    // @ts-ignore
    return persona.elevenLabsVoiceId as string;
  }

  const payload: any = {
    voice_description: voiceDescription,
    ...(sampleText ? { text: sampleText } : { auto_generate_text: true }),
  };

  let voiceId: string | undefined;
  try {
    // ElevenLabs Text-to-Voice design endpoint (see: https://elevenlabs.io/docs/api-reference/text-to-voice/design)
    const { data: designData } = await axios.post(`${BASE_URL}/text-to-voice/design`, payload, {
      headers: headers(),
    });

    const generatedVoiceId = designData?.previews?.[2]?.generated_voice_id || designData?.generated_voice_id;

    if (!generatedVoiceId) throw new Error('ElevenLabs did not return generated_voice_id');

    // Second step: create a permanent voice from the preview so we can reuse it with TTS
    const createPayload = {
      voice_name: persona.name?.slice(0, 100) || 'Persona Voice',
      voice_description: voiceDescription.padEnd(20, ' '), // must be at least 20 chars
      generated_voice_id: generatedVoiceId,
    };

    const { data: createData } = await axios.post(`${BASE_URL}/text-to-voice`, createPayload, {
      headers: headers(),
    });

    voiceId = createData?.voice_id;
  } catch (err) {
    console.error('ElevenLabs voice creation failed:', err);
    throw err;
  }

  if (!voiceId) throw new Error('ElevenLabs did not return voice_id');

  // Persist
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  persona.elevenLabsVoiceId = voiceId;
  // @ts-ignore
  persona.elevenLabsVoiceHash = currentHash;
  await persona.save();

  return voiceId as string;
}

// ----------------------- Text-to-Speech -----------------------------------

export interface TTSOptions {
  text: string;
  voiceId: string;
  format?: 'mp3' | 'wav' | 'pcm';
  stability?: number; // 0-1
  similarity_boost?: number; // 0-1
  style?: number; // 0-1 (style exaggeration)
  modelId?: string; // e.g. "eleven_v3" (flagship expressive model)
}

/**
 * Generate / stream TTS audio for the given text and ElevenLabs voice.
 * Returns a Buffer containing the audio.
 */
export async function generateTTS({ text, voiceId, format = 'mp3', stability = 0.46, similarity_boost = 0.8, style = 0.35, modelId = 'eleven_multilingual_v2', }: TTSOptions): Promise<Buffer> {
  const url = `${BASE_URL}/text-to-speech/${voiceId}`;
  const body: any = {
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

  const response = await axios.post(url, body, {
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
export async function speakAsPersona({ personaId, text }: { personaId: string; text: string; }) {
  // Pass the narration text to ensurePersonaVoice so ElevenLabs can design the voice using a real sample
  const voiceId = await ensurePersonaVoice(personaId, text);
  return await generateTTS({ text, voiceId });
}

// ----------------------- Voice deletion ---------------------------------

export async function deleteVoice(voiceId: string) {
  if (!voiceId) return;
  try {
    await axios.delete(`${BASE_URL}/voices/${voiceId}`, { headers: headers(false) });
  } catch (err: any) {
    if (err?.response?.status !== 404) {
      console.warn('Failed to delete ElevenLabs voice', voiceId, err?.response?.status || err.message);
    }
  }
} 