"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OpenAIImageService = void 0;
const openai_1 = __importDefault(require("openai"));
const axios_1 = __importDefault(require("axios"));
const avatar_prompts_1 = require("../prompts/avatar.prompts");
const openai = new openai_1.default({ apiKey: process.env.OPENAI_API_KEY });
class OpenAIImageService {
    static async generateAvatarBuffer(persona) {
        const prompt = (0, avatar_prompts_1.personaAvatarPrompt)(persona);
        const response = await openai.images.generate({
            model: 'dall-e-3',
            prompt,
            size: '1024x1024',
            n: 1,
        });
        if (!response?.data?.length) {
            throw new Error('OpenAI image generation returned no data.');
        }
        // The DALL·E 3 API returns image URLs.
        // @ts-ignore – SDK fields are not typed yet
        const url = response.data[0].url;
        if (!url) {
            throw new Error('OpenAI image generation response missing url field.');
        }
        const imageRes = await axios_1.default.get(url, { responseType: 'arraybuffer' });
        return Buffer.from(imageRes.data);
    }
}
exports.OpenAIImageService = OpenAIImageService;
