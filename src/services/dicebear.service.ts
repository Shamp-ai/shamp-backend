import { createAvatar } from '@dicebear/core';
import { notionists } from '@dicebear/collection';

export class DicebearService {
  static generateAvatarSvg(seed: string): string {
    // You can customize options here based on persona data
    return createAvatar(notionists, { seed }).toString();
  }
} 