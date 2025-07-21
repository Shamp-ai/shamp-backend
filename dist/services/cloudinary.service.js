"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CloudinaryService = void 0;
const cloudinary_1 = require("cloudinary");
const streamifier_1 = __importDefault(require("streamifier"));
cloudinary_1.v2.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});
class CloudinaryService {
    static uploadAvatarSvg(svgString, filename) {
        return new Promise((resolve, reject) => {
            const uploadStream = cloudinary_1.v2.uploader.upload_stream({
                resource_type: 'image',
                folder: 'personas',
                public_id: filename,
                format: 'svg',
            }, (error, result) => {
                if (error)
                    return reject(error);
                if (!result || !result.secure_url) {
                    return reject(new Error('Cloudinary upload failed: No result or secure_url.'));
                }
                resolve(result.secure_url);
            });
            streamifier_1.default.createReadStream(Buffer.from(svgString)).pipe(uploadStream);
        });
    }
    static async deleteAvatar(publicId) {
        await cloudinary_1.v2.uploader.destroy(publicId, { resource_type: 'image' });
    }
    static uploadScreenshotBuffer(buffer, filename) {
        return new Promise((resolve, reject) => {
            const uploadStream = cloudinary_1.v2.uploader.upload_stream({
                resource_type: 'image',
                folder: 'project_previews',
                public_id: filename,
                format: 'jpg',
            }, (error, result) => {
                if (error)
                    return reject(error);
                if (!result || !result.secure_url) {
                    return reject(new Error('Cloudinary upload failed: No result or secure_url.'));
                }
                resolve(result.secure_url);
            });
            streamifier_1.default.createReadStream(buffer).pipe(uploadStream);
        });
    }
    static uploadAvatarBuffer(buffer, filename, format = 'jpg') {
        return new Promise((resolve, reject) => {
            const uploadStream = cloudinary_1.v2.uploader.upload_stream({
                resource_type: 'image',
                folder: 'personas',
                public_id: filename,
                format,
            }, (error, result) => {
                if (error)
                    return reject(error);
                if (!result || !result.secure_url) {
                    return reject(new Error('Cloudinary upload failed: No result or secure_url.'));
                }
                resolve(result.secure_url);
            });
            streamifier_1.default.createReadStream(buffer).pipe(uploadStream);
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
    static uploadAudioBuffer(buffer, filename, format = 'mp3') {
        return new Promise((resolve, reject) => {
            const uploadStream = cloudinary_1.v2.uploader.upload_stream({
                resource_type: 'video', // Cloudinary treats audio as video resources
                folder: 'persona_narrations',
                public_id: filename,
                format,
            }, (error, result) => {
                if (error)
                    return reject(error);
                if (!result || !result.secure_url) {
                    return reject(new Error('Cloudinary upload failed: No result or secure_url.'));
                }
                resolve(result.secure_url);
            });
            streamifier_1.default.createReadStream(buffer).pipe(uploadStream);
        });
    }
    /**
     * Delete an uploaded audio resource in Cloudinary.
     * @param publicId The Cloudinary public_id (e.g., "persona_narrations/12345")
     */
    static async deleteAudio(publicId) {
        try {
            await cloudinary_1.v2.uploader.destroy(publicId, { resource_type: 'video' });
        }
        catch (err) {
            console.error('Cloudinary audio delete error:', err);
            throw err;
        }
    }
}
exports.CloudinaryService = CloudinaryService;
