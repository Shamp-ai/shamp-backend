import axios from 'axios';
import OpenAI from 'openai';
import { avatarOptionsPrompt } from '../prompts/avatarOptions.prompts';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

// Allowed values for avataaars (partial, add more as needed)
const allowedAvataaarsOptions: Record<string, string[]> = {
  accessories: ['Blank', 'Kurt', 'Prescription01', 'Prescription02', 'Round', 'Sunglasses', 'Wayfarers'],
  clothing: ['BlazerShirt', 'BlazerSweater', 'CollarSweater', 'GraphicShirt', 'Hoodie', 'Overall', 'ShirtCrewNeck', 'ShirtScoopNeck', 'ShirtVNeck'],
  eyebrows: ['Default', 'Angry', 'AngryNatural', 'DefaultNatural', 'FlatNatural', 'RaisedExcited', 'RaisedExcitedNatural', 'SadConcerned', 'SadConcernedNatural', 'UnibrowNatural', 'UpDown', 'UpDownNatural'],
  eyes: ['Default', 'Close', 'Cry', 'Dizzy', 'EyeRoll', 'Happy', 'Hearts', 'Side', 'Squint', 'Surprised', 'Wink', 'WinkWacky'],
  facialHair: ['Blank', 'BeardMedium', 'BeardLight', 'BeardMajestic', 'MoustacheFancy', 'MoustacheMagnum'],
  facialHairColor: ['Auburn', 'Black', 'Blonde', 'BlondeGolden', 'Brown', 'BrownDark', 'Platinum', 'Red'],
  hairColor: ['Auburn', 'Black', 'Blonde', 'BlondeGolden', 'Brown', 'BrownDark', 'PastelPink', 'Platinum', 'Red', 'SilverGray'],
  mouth: ['Concerned', 'Default', 'Disbelief', 'Eating', 'Grimace', 'Sad', 'ScreamOpen', 'Serious', 'Smile', 'Tongue', 'Twinkle', 'Vomit'],
  skinColor: ['Tanned', 'Yellow', 'Pale', 'Light', 'Brown', 'DarkBrown', 'Black'],
  top: ['NoHair', 'Eyepatch', 'Hat', 'Hijab', 'Turban', 'WinterHat1', 'WinterHat2', 'WinterHat3', 'WinterHat4', 'LongHairBigHair', 'LongHairBob', 'LongHairBun', 'LongHairCurly', 'LongHairCurvy', 'LongHairDreads', 'LongHairFrida', 'LongHairFro', 'LongHairFroBand', 'LongHairNotTooLong', 'LongHairShavedSides', 'LongHairMiaWallace', 'LongHairStraight', 'LongHairStraight2', 'LongHairStraightStrand', 'ShortHairDreads01', 'ShortHairDreads02', 'ShortHairFrizzle', 'ShortHairShaggyMullet', 'ShortHairShortCurly', 'ShortHairShortFlat', 'ShortHairShortRound', 'ShortHairShortWaved', 'ShortHairSides', 'ShortHairTheCaesar', 'ShortHairTheCaesarSidePart'],
};

// Allowed values for avataaars-neutral (partial, add more as needed)
const allowedAvataaarsNeutralOptions: Record<string, string[]> = {
  eyebrows: ['Default', 'Angry', 'Sad', 'Raised', 'Unibrow'],
  eyes: ['Default', 'Happy', 'Squint', 'Surprised', 'Wink'],
  mouth: ['Default', 'Smile', 'Frown', 'Open', 'Serious'],
  nose: ['Default', 'Round', 'Pointed', 'Wide'],
  backgroundColor: ['Blue', 'Green', 'Red', 'Yellow', 'Purple', 'Orange', 'Pink', 'Gray'],
};

function isValidOption(style: string, option: string, value: string) {
  if (style === 'avataaars' && allowedAvataaarsOptions[option]) {
    return allowedAvataaarsOptions[option].includes(value);
  }
  if (style === 'avataaars-neutral' && allowedAvataaarsNeutralOptions[option]) {
    return allowedAvataaarsNeutralOptions[option].includes(value);
  }
  return true; // If not in the list, allow (for numeric or probability fields)
}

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

    // 3. Build DiceBear API URL with validated options
    const baseUrl = `https://api.dicebear.com/8.x/${style}/svg?seed=${encodeURIComponent(persona.name)}`;
    const params = Object.entries(options)
      .filter(([k, v]) => v !== null && v !== undefined && isValidOption(style, k, v))
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    let url = params ? `${baseUrl}&${params}` : baseUrl;

    // 4. Fetch SVG from DiceBear, fallback to just the seed if 400 error
    try {
      const response = await axios.get(url);
      return response.data;
    } catch (err: any) {
      if (err.response && err.response.status === 400) {
        // Retry with just the seed
        const fallbackResponse = await axios.get(baseUrl);
        return fallbackResponse.data;
      }
      throw err;
    }
  }
} 