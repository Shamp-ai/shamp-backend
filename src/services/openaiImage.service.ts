import OpenAI from 'openai';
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
      response_format: 'b64_json',
      output_format: 'jpeg',
      quality: 'medium',
    } as any);

    if (!response?.data?.length) {
      throw new Error('OpenAI image generation returned no data.');
    }

    // @ts-ignore – SDK returns b64_json field
    const base64 = response.data[0].b64_json as string | undefined;
    if (!base64) {
      throw new Error('OpenAI image generation missing b64_json field.');
    }

    return Buffer.from(base64, 'base64');
  }
} 