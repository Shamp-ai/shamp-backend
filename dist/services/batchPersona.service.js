"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateBatchPersona = generateBatchPersona;
const openai_1 = __importDefault(require("openai"));
const persona_model_1 = __importDefault(require("../models/persona.model"));
const batchPersona_model_1 = __importDefault(require("../models/batchPersona.model"));
const personaBatch_prompts_1 = require("../prompts/personaBatch.prompts");
const dicebear_service_1 = require("./dicebear.service");
const cloudinary_service_1 = require("./cloudinary.service");
const openaiImage_service_1 = require("./openaiImage.service");
const openai = new openai_1.default({ apiKey: process.env.OPENAI_API_KEY });
async function generateBatchPersona({ count, targetAudience, diversity, requiredFields = ["name", "description"], additionalContext, name, description, createdBy, workspace, }) {
    try {
        // 1. Build the prompt
        const prompt = (0, personaBatch_prompts_1.personaBatchPrompt)({
            count,
            targetAudience,
            diversity,
            requiredFields,
            additionalContext,
        });
        // 2. Call the LLM
        const completion = await openai.chat.completions.create({
            model: 'gpt-4.1',
            messages: [{ role: 'system', content: prompt }],
            max_tokens: 2000,
            temperature: 0.7,
        });
        const llmRaw = completion.choices[0].message.content || '';
        // 3. Parse the personas
        let personas = [];
        try {
            personas = JSON.parse(llmRaw);
        }
        catch (err) {
            // Try to extract JSON array if extra text is present
            const jsonStart = llmRaw.indexOf('[');
            const jsonEnd = llmRaw.lastIndexOf(']');
            if (jsonStart !== -1 && jsonEnd !== -1) {
                personas = JSON.parse(llmRaw.slice(jsonStart, jsonEnd + 1));
            }
            else {
                throw new Error('Failed to parse LLM output as JSON array.');
            }
        }
        // 4. Validate and save each persona (with avatar)
        const required = requiredFields;
        const personaDocs = [];
        for (const persona of personas) {
            // Ensure required fields are present
            for (const field of required) {
                if (!persona[field]) {
                    throw new Error(`Persona missing required field: ${field}`);
                }
            }
            // Try DALL·E 3 avatar generation first; fallback to DiceBear
            let avatarUrl = '';
            try {
                const avatarBuffer = await openaiImage_service_1.OpenAIImageService.generateAvatarBuffer(persona);
                avatarUrl = await cloudinary_service_1.CloudinaryService.uploadAvatarBuffer(avatarBuffer, persona.name.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now(), 'jpg');
            }
            catch (imageErr) {
                try {
                    const avatarSvg = await dicebear_service_1.DicebearService.generateAvatarSvg(persona);
                    avatarUrl = await cloudinary_service_1.CloudinaryService.uploadAvatarSvg(avatarSvg, persona.name.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now());
                }
                catch (uploadErr) {
                    avatarUrl = '';
                }
            }
            // Save persona with avatarUrl
            const personaDoc = await persona_model_1.default.create({
                ...persona,
                createdBy,
                workspace,
                avatarUrl,
            });
            personaDocs.push(personaDoc);
        }
        // 5. Create BatchPersona document
        const batchPersona = await batchPersona_model_1.default.create({
            name,
            description,
            personas: personaDocs.map(p => p._id),
            generationParams: { count, targetAudience, diversity, requiredFields, additionalContext },
            createdBy,
            workspace,
        });
        return batchPersona;
    }
    catch (err) {
        console.error('Batch persona generation error:', err);
        throw err;
    }
}
