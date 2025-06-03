export class DicebearService {
  static async generateAvatarSvg(seed: string): Promise<string> {
    // Dynamically import ESM modules
    const { createAvatar } = await import('@dicebear/core');
    const { notionists } = await import('@dicebear/collection');
    // You can customize options here based on persona data
    return createAvatar(notionists, { seed }).toString();
  }
} 