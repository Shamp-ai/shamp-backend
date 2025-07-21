"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOP_UX_UI_URLS = void 0;
exports.extractUxUiBestPractices = extractUxUiBestPractices;
exports.extractBestPracticeFromUrl = extractBestPracticeFromUrl;
exports.runExtractBestPracticeFromUrlController = runExtractBestPracticeFromUrlController;
exports.runExtractUxUiBestPracticesController = runExtractUxUiBestPracticesController;
// Firecrawl service for extracting UX/UI best practices
const firecrawl_js_1 = __importDefault(require("@mendable/firecrawl-js"));
const firecrawl_prompts_1 = require("../prompts/firecrawl.prompts");
const firecrawlMemory_service_1 = require("./firecrawlMemory.service");
const FIRECRAWL_API_KEY = process.env.FIRECRAWL_API_KEY;
if (!FIRECRAWL_API_KEY)
    throw new Error('FIRECRAWL_API_KEY is not set');
const app = new firecrawl_js_1.default({ apiKey: FIRECRAWL_API_KEY });
exports.TOP_UX_UI_URLS = [
    'https://www.nngroup.com/articles/',
    'https://www.interaction-design.org/literature/',
    'https://uxdesign.cc/',
    'https://uxcel.com/blog/',
    'https://www.smashingmagazine.com/category/ux/',
    'https://www.smashingmagazine.com/category/accessibility/',
    'https://www.smashingmagazine.com/category/design/',
    'https://www.digital.gov/resources',
    'https://lawsofux.com/articles/',
    'https://uxchecklist.github.io/'
];
/**
 * Extract UX/UI best practices from a list of URLs using Firecrawl.
 * @param urls Array of URLs to extract from (defaults to TOP_UX_UI_URLS)
 * @returns Array of best practices: { title, content }
 */
async function extractUxUiBestPractices(urls = exports.TOP_UX_UI_URLS) {
    const schema = {
        type: "object",
        properties: {
            title: { type: "string" },
            content: { type: "string" }
        },
        required: ["title", "content"]
    };
    const result = await app.extract(urls, { prompt: firecrawl_prompts_1.firecrawlUxUiBestPracticesPrompt, schema, enableWebSearch: false });
    let rawData = null;
    if (result && typeof result === 'object') {
        if (result.data) {
            rawData = result.data;
        }
    }
    if (rawData && typeof rawData === 'object' && rawData.title && rawData.content) {
        // Save to DB
        const saved = await (0, firecrawlMemory_service_1.addBestPracticeMemory)({ title: rawData.title, content: rawData.content });
        return saved;
    }
    if (result && result.error) {
        throw new Error(result.error);
    }
    return null;
}
// --- Single-URL helper ----------------------------------------------------
/**
 * Extract exactly one best-practice object (title + full content) from a single URL.
 * Useful for quick manual testing of the prompt/schema without crawling many sites.
 * Returns undefined if the LLM didn't return any items.
 */
async function extractBestPracticeFromUrl(url) {
    return await extractUxUiBestPractices([url]);
}
/** Express controller: POST /api/firecrawl/extract-single { url } */
async function runExtractBestPracticeFromUrlController(req, res) {
    const { url } = req.body;
    if (!url || typeof url !== 'string') {
        return res.status(400).json({ error: 'Missing url in request body' });
    }
    try {
        const doc = await extractBestPracticeFromUrl(url);
        if (!doc)
            return res.status(500).json({ error: 'No article extracted' });
        res.json({ success: true, doc });
    }
    catch (err) {
        console.error('Firecrawl single-URL extraction error:', err);
        res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
}
async function runExtractUxUiBestPracticesController(req, res) {
    try {
        const docs = await extractUxUiBestPractices();
        res.json({ success: true, count: docs ? 1 : 0, docs });
    }
    catch (err) {
        // Log the full error for debugging
        console.error('Firecrawl extraction error:', err);
        let errorMsg = err instanceof Error ? err.message : String(err);
        // If error has a response with data (axios style), include it
        if (err && err.response && err.response.data) {
            errorMsg += ` | Response data: ${JSON.stringify(err.response.data)}`;
        }
        res.status(500).json({ success: false, error: errorMsg });
    }
}
