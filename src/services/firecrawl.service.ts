// Firecrawl service for extracting UX/UI best practices
import FirecrawlApp from '@mendable/firecrawl-js';
import { firecrawlUxUiBestPracticesPrompt } from '../prompts/firecrawl.prompts';
import { Request, Response } from 'express';

const FIRECRAWL_API_KEY = process.env.FIRECRAWL_API_KEY;
if (!FIRECRAWL_API_KEY) throw new Error('FIRECRAWL_API_KEY is not set');

const app = new FirecrawlApp({ apiKey: FIRECRAWL_API_KEY });

export const TOP_UX_UI_URLS = [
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
export async function extractUxUiBestPractices(urls: string[] = TOP_UX_UI_URLS) {
  const schema = {
    type: "object",
    properties: {
      title: { type: "string" },
      content: { type: "string" }
    },
    required: ["title", "content"]
  };
  const result = await app.extract(urls, { prompt: firecrawlUxUiBestPracticesPrompt, schema, enableWebSearch: false });
  console.log('Firecrawl raw result:', JSON.stringify(result, null, 2));

  let rawData: any = null;
  if (result && typeof result === 'object') {
    if ((result as any).data) {
      rawData = (result as any).data;
    }
  }

  if (rawData && typeof rawData === 'object' && rawData.title && rawData.content) {
    return rawData;
  }
  if (result && (result as any).error) {
    throw new Error((result as any).error);
  }
  return null;
}

// --- Single-URL helper ----------------------------------------------------

/**
 * Extract exactly one best-practice object (title + full content) from a single URL.
 * Useful for quick manual testing of the prompt/schema without crawling many sites.
 * Returns undefined if the LLM didn't return any items.
 */
export async function extractBestPracticeFromUrl(url: string) {
  return await extractUxUiBestPractices([url]);
}

/** Express controller: GET /api/firecrawl/extract-single?url=https://… */
export async function runExtractBestPracticeFromUrlController(req: Request, res: Response) {
  const { url } = req.query;
  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'Missing ?url parameter' });
  }
  try {
    const doc = await extractBestPracticeFromUrl(url);
    if (!doc) return res.status(500).json({ error: 'No article extracted' });
    res.json({ success: true, doc });
  } catch (err: any) {
    console.error('Firecrawl single-URL extraction error:', err);
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
}

export async function runExtractUxUiBestPracticesController(req: Request, res: Response) {
  try {
    const docs = await extractUxUiBestPractices();
    res.json({ success: true, count: docs ? 1 : 0, docs });
  } catch (err: any) {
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