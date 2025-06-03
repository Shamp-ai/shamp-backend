import axios from 'axios';

export class DicebearService {
  static async generateAvatarSvg(seed: string): Promise<string> {
    // You can change 'notionists' to any other style if you want
    const url = `https://api.dicebear.com/8.x/notionists/svg?seed=${encodeURIComponent(seed)}`;
    const response = await axios.get(url);
    return response.data; // SVG string
  }
} 