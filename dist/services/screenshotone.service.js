"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScreenshotOneService = void 0;
const axios_1 = __importDefault(require("axios"));
const SCREENSHOTONE_KEY = process.env.SCREENSHOTONE_KEY;
class ScreenshotOneService {
    /**
     * Fetch a screenshot image buffer for a given URL using ScreenshotOne API.
     * @param url The website URL to screenshot
     * @returns Buffer (image data)
     */
    static async getScreenshot(url) {
        const response = await (0, axios_1.default)({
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
exports.ScreenshotOneService = ScreenshotOneService;
