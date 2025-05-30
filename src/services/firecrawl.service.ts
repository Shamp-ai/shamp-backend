// Firecrawl service for extracting UX/UI best practices
import FirecrawlApp from '@mendable/firecrawl-js';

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
  'https://uxchecklist.github.io/',
  'https://uxplanet.org/',
  'https://uxmovement.com/',
  'https://www.uxmatters.com/',
  'https://uxmag.com/',
  'https://alistapart.com/',
  'https://www.uxtweak.com/guides/',
  'https://blog.uxtweak.com/'
];

const prompt = `
Extract a list of UX/UI best practices, heuristics, and actionable guidelines from this page. 
For each best practice, include:
- A short title
- A concise description
- (If available) A direct quote or summary from the page
- The URL
Return as an array of objects with keys: title, description, quote, url.
`;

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
            url: { type: "string" }
          },
          required: ["title", "description", "url"]
        }
      }
    },
    required: ["best_practices"]
  };
  const result = await app.extract(urls, { prompt, schema, enableWebSearch: true });
  if (result && (result as any).success && (result as any).data && (result as any).data.best_practices) {
    return (result as any).data.best_practices;
  }
  if (result && !(result as any).success && (result as any).error) {
    throw new Error((result as any).error);
  }
  return [];
} 