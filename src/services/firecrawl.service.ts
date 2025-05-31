// Firecrawl service for extracting UX/UI best practices
import FirecrawlApp from '@mendable/firecrawl-js';
import { firecrawlUxUiBestPracticesPrompt } from '../prompts/firecrawl.prompts';
import { addBestPracticeMemory } from './firecrawlMemory.service';
import UxUiBestPractice from '../models/uxUiBestPractice.model';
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
 * @returns Array of best practices: { title, description, quote, url }
 */
export async function extractUxUiBestPractices(urls: string[] = TOP_UX_UI_URLS) {
  const schema = {
    type: "object",
    properties: {
      best_practices: {
        type: "array",
        items: {
          type: "object",
          properties: {
            title: { type: "string" },
            description: { type: "string" },
            quote: { type: "string" },
            url: { type: "string" },
            content: { type: "string" }
          },
          required: ["title", "description"]
        }
      }
    },
    required: ["best_practices"]
  };
  const result = await app.extract(urls, { prompt: firecrawlUxUiBestPracticesPrompt, schema, enableWebSearch: true });
  if (result && (result as any).success && (result as any).data && (result as any).data.best_practices) {
    const bestPractices = (result as any).data.best_practices;
    // Delete old best practices only if extraction succeeded
    await UxUiBestPractice.deleteMany({});
    // Add each best practice to memory and collect the created docs
    const docs = [];
    for (const bp of bestPractices) {
      const doc = await addBestPracticeMemory(bp);
      docs.push(doc);
    }
    return docs;
  }
  if (result && !(result as any).success && (result as any).error) {
    throw new Error((result as any).error);
  }
  return [];
}

export async function runExtractUxUiBestPracticesController(req: Request, res: Response) {
  try {
    const docs = await extractUxUiBestPractices();
    res.json({ success: true, count: docs.length, docs });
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