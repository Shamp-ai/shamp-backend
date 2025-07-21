"use strict";
// Prompt for Firecrawl: extract article title and full content
Object.defineProperty(exports, "__esModule", { value: true });
exports.firecrawlUxUiBestPracticesPrompt = void 0;
exports.firecrawlUxUiBestPracticesPrompt = `
Extract the full content of the article from the provided URL.
Return a JSON object with:
  - title: the article's exact headline
  - content: the full article text
`;
