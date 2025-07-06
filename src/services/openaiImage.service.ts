import OpenAI from 'openai';
import axios from 'axios';
import { personaAvatarPrompt } from '../prompts/avatar.prompts';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

export class OpenAIImageService {
  static async generateAvatarBuffer(persona: {
    name: string;
    gender?: string;
    traits?: any;
    background?: string;
    description?: string;
    goals?: string[];
    frustrations?: string[];
    preferredDevices?: string[];
  }): Promise<Buffer> {
    const prompt = personaAvatarPrompt(persona);

    const response = await openai.images.generate({
      model: 'gpt-image-1',
      prompt,
      size: '1024x1024',
      output_format: 'jpeg',
      quality: 'high',
    } as any);

    if (!response?.data?.length) {
      throw new Error('OpenAI image generation returned no data.');
    }

    // Prefer base64 payload; fall back to fetching URL if provided.
    // @ts-ignore – SDK fields are not typed yet
    const base64 = response.data[0].b64_json as string | undefined;
    if (base64) {
      return Buffer.from(base64, 'base64');
    }

    // If only a URL is returned, fetch the image bytes.
    // @ts-ignore
    const url = response.data[0].url as string | undefined;
    if (!url) {
      throw new Error('OpenAI image generation response missing both b64_json and url fields.');
    }

    const imageRes = await axios.get<ArrayBuffer>(url, { responseType: 'arraybuffer' });
    return Buffer.from(imageRes.data);
  }
} 