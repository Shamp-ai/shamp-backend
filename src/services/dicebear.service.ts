import axios from 'axios';
import OpenAI from 'openai';
import { avatarOptionsPrompt } from '../prompts/avatarOptions.prompts';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

export class DicebearService {
  static async generateAvatarSvg(persona: {
    name: string;
    gender?: string;
    traits?: any;
    background?: string;
    description?: string;
    goals?: string[];
    frustrations?: string[];
    preferredDevices?: string[];
  }): Promise<string> {
    // Choose style based on gender
    let style: 'avataaars' | 'avataaars-neutral' = 'avataaars';
    if (persona.gender && persona.gender.toLowerCase() === 'prefer not to say') {
      style = 'avataaars-neutral';
    }

    // 1. Generate prompt for LLM
    const prompt = avatarOptionsPrompt(persona, style);

    // 2. Call LLM to get avatar options
    let options: Record<string, any> = {};
    try {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4.1',
        messages: [{ role: 'system', content: prompt }],
        max_tokens: 400,
        temperature: 0.5,
      });
      const llmRaw = completion.choices[0].message.content || '';
      options = JSON.parse(llmRaw);
    } catch (err) {
      // If LLM fails, fallback to empty options
      options = {};
    }

    // 3. Build DiceBear API URL with options
    const baseUrl = `https://api.dicebear.com/8.x/${style}/svg?seed=${encodeURIComponent(persona.name)}`;
    const params = Object.entries(options)
      .filter(([_, v]) => v !== null && v !== undefined)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    const url = params ? `${baseUrl}&${params}` : baseUrl;

    // 4. Fetch SVG from DiceBear
    const response = await axios.get(url);
    return response.data;
  }
} 