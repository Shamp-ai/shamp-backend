import crypto from 'crypto';
import LinkModel from '../models/link.model';

const BASE62 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

function encodeBase62(bytes: Buffer): string {
  let num = BigInt('0x' + bytes.toString('hex'));
  const base = BigInt(62);
  let output = '';
  while (num > 0) {
    const rem = Number(num % base);
    output = BASE62[rem] + output;
    num = num / base;
  }
  return output.padStart(6, '0');
}

function generateSlug(length = 6): string {
  // Generate random bytes and encode to base62 then slice
  const bytes = crypto.randomBytes(Math.ceil((length * Math.log(62)) / Math.log(256)));
  const full = encodeBase62(bytes);
  return full.slice(0, length);
}

const FIGMA_PROTO_REGEX = /^https?:\/\/www\.figma\.com\/proto\//i;

/**
 * If the given url is a Figma prototype link, shorten it (create or reuse mapping)
 * Otherwise returns null.
 */
export async function shortenFigmaLink(url: string, workspaceId?: string): Promise<string | null> {
  if (!FIGMA_PROTO_REGEX.test(url)) return null;

  // Check existing mapping first
  const existing = await LinkModel.findOne({ originalUrl: url, workspace: workspaceId ?? undefined });
  if (existing) {
    return `/l/${existing.slug}`;
  }

  // Try generate unique slug
  let slug: string;
  let attempts = 0;
  do {
    slug = generateSlug(7);
    // eslint-disable-next-line no-await-in-loop
    const taken = await LinkModel.findOne({ slug });
    if (!taken) break;
    attempts += 1;
  } while (attempts < 5);

  if (!slug) throw new Error('Failed to generate unique slug');

  await LinkModel.create({ slug, originalUrl: url, workspace: workspaceId });
  let base = process.env.PUBLIC_BACKEND_URL;
  if (!base && process.env.API_BASE_URL) {
    base = process.env.API_BASE_URL.replace(/\/api$/, '');
  }
  if (!base) base = '';
  return `${base}/l/${slug}`;
} 