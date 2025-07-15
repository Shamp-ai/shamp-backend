import { v2 as cloudinary } from 'cloudinary';
import streamifier from 'streamifier';

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export class CloudinaryService {
  static uploadAvatarSvg(svgString: string, filename: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          resource_type: 'image',
          folder: 'personas',
          public_id: filename,
          format: 'svg',
        },
        (error, result) => {
          if (error) return reject(error);
          if (!result || !result.secure_url) {
            return reject(new Error('Cloudinary upload failed: No result or secure_url.'));
          }
          resolve(result.secure_url);
        }
      );
      streamifier.createReadStream(Buffer.from(svgString)).pipe(uploadStream);
    });
  }

  static async deleteAvatar(publicId: string): Promise<void> {
    await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
  }

  static uploadScreenshotBuffer(buffer: Buffer, filename: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          resource_type: 'image',
          folder: 'project_previews',
          public_id: filename,
          format: 'jpg',
        },
        (error, result) => {
          if (error) return reject(error);
          if (!result || !result.secure_url) {
            return reject(new Error('Cloudinary upload failed: No result or secure_url.'));
          }
          resolve(result.secure_url);
        }
      );
      streamifier.createReadStream(buffer).pipe(uploadStream);
    });
  }

  static uploadAvatarBuffer(buffer: Buffer, filename: string, format: 'jpg' | 'png' = 'jpg'): Promise<string> {
    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          resource_type: 'image',
          folder: 'personas',
          public_id: filename,
          format,
        },
        (error, result) => {
          if (error) return reject(error);
          if (!result || !result.secure_url) {
            return reject(new Error('Cloudinary upload failed: No result or secure_url.'));
          }
          resolve(result.secure_url);
        }
      );
      streamifier.createReadStream(buffer).pipe(uploadStream);
    });
  }

  /**
   * Upload an audio buffer (e.g. MP3 narration) to Cloudinary.
   * Uses resource_type "video" which supports audio formats.
   * @param buffer The audio buffer
   * @param filename Desired public id (without extension)
   * @param format File format, defaults to mp3
   * @returns Secure URL of the uploaded audio
   */
  static uploadAudioBuffer(buffer: Buffer, filename: string, format: 'mp3' | 'wav' = 'mp3'): Promise<string> {
    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          resource_type: 'video', // Cloudinary treats audio as video resources
          folder: 'persona_narrations',
          public_id: filename,
          format,
        },
        (error, result) => {
          if (error) return reject(error);
          if (!result || !result.secure_url) {
            return reject(new Error('Cloudinary upload failed: No result or secure_url.'));
          }
          resolve(result.secure_url);
        }
      );
      streamifier.createReadStream(buffer).pipe(uploadStream);
    });
  }

  /**
   * Delete an uploaded audio resource in Cloudinary.
   * @param publicId The Cloudinary public_id (e.g., "persona_narrations/12345")
   */
  static async deleteAudio(publicId: string): Promise<void> {
    try {
      await cloudinary.uploader.destroy(publicId, { resource_type: 'video' });
    } catch (err) {
      console.error('Cloudinary audio delete error:', err);
      throw err;
    }
  }
} 