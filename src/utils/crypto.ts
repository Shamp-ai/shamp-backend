import crypto from 'crypto';

// AES-256-GCM encryption/decryption utility
// Key must be 32 bytes (256 bits)
const ENCRYPTION_KEY = process.env.CREDENTIALS_ENCRYPTION_KEY || '';
if (ENCRYPTION_KEY.length !== 32) {
  throw new Error('CREDENTIALS_ENCRYPTION_KEY must be 32 characters (256 bits) long');
}
const IV_LENGTH = 12; // GCM standard

/**
 * Encrypts a string using AES-256-GCM.
 * @param {string} text - The plaintext to encrypt.
 * @returns {string} - The encrypted data (base64: iv:ciphertext:authTag)
 */
export function encrypt(text: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(ENCRYPTION_KEY), iv);
  let encrypted = cipher.update(text, 'utf8', 'base64');
  encrypted += cipher.final('base64');
  const authTag = cipher.getAuthTag();
  // Return iv, encrypted, and authTag as base64-encoded string
  return [iv.toString('base64'), encrypted, authTag.toString('base64')].join(':');
}

/**
 * Decrypts a string using AES-256-GCM.
 * @param {string} encrypted - The encrypted data (base64: iv:ciphertext:authTag)
 * @returns {string} - The decrypted plaintext
 */
export function decrypt(encrypted: string): string {
  try {
    const [ivB64, encryptedB64, authTagB64] = encrypted.split(':');
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(authTagB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(ENCRYPTION_KEY), iv);
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedB64, 'base64', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (err) {
    throw new Error('Failed to decrypt data: ' + (err as Error).message);
  }
} 