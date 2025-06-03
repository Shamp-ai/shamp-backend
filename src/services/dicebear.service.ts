import axios from 'axios';

export class DicebearService {
  static async generateAvatarSvg(seed: string, gender?: string): Promise<string> {
    let url = `https://api.dicebear.com/8.x/personas/svg?seed=${encodeURIComponent(seed)}`;
    if (gender && gender !== 'Prefer not to say') {
      url += `&gender=${encodeURIComponent(gender)}`;
    }
    const response = await axios.get(url);
    return response.data;
  }
} 