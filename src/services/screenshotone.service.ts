import axios from 'axios';

const SCREENSHOTONE_KEY = process.env.SCREENSHOTONE_KEY || 'FsfC58teLxwAQw';

export class ScreenshotOneService {
  /**
   * Fetch a screenshot image buffer for a given URL using ScreenshotOne API.
   * @param url The website URL to screenshot
   * @returns Buffer (image data)
   */
  static async getScreenshot(url: string): Promise<Buffer> {
    const response = await axios({
      method: 'GET',
      url: 'https://api.screenshotone.com/take',
      params: {
        access_key: SCREENSHOTONE_KEY,
        url,
        format: 'jpg',
        block_cookie_banners: 'true',
        block_trackers: 'true',
        timeout: '60',
        image_quality: '80',
      },
      responseType: 'arraybuffer',
    });
    return Buffer.from(response.data);
  }
} 