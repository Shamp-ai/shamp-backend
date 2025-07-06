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
      model: 'dall-e-3',
      prompt,
      size: '1024x1024',
      n: 1,
    } as any);

    if (!response?.data?.length) {
      throw new Error('OpenAI image generation returned no data.');
    }

    // The DALL·E 3 API returns image URLs.
    // @ts-ignore – SDK fields are not typed yet
    const url = response.data[0].url as string | undefined;
    if (!url) {
      throw new Error('OpenAI image generation response missing url field.');
    }

    const imageRes = await axios.get<ArrayBuffer>(url, { responseType: 'arraybuffer' });
    return Buffer.from(imageRes.data);
  }
} 