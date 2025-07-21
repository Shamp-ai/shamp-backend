"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.encrypt = encrypt;
exports.decrypt = decrypt;
const crypto_1 = __importDefault(require("crypto"));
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
function encrypt(text) {
    const iv = crypto_1.default.randomBytes(IV_LENGTH);
    const cipher = crypto_1.default.createCipheriv('aes-256-gcm', Buffer.from(ENCRYPTION_KEY), iv);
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
function decrypt(encrypted) {
    try {
        const [ivB64, encryptedB64, authTagB64] = encrypted.split(':');
        const iv = Buffer.from(ivB64, 'base64');
        const authTag = Buffer.from(authTagB64, 'base64');
        const decipher = crypto_1.default.createDecipheriv('aes-256-gcm', Buffer.from(ENCRYPTION_KEY), iv);
        decipher.setAuthTag(authTag);
        let decrypted = decipher.update(encryptedB64, 'base64', 'utf8');
        decrypted += decipher.final('utf8');
        return decrypted;
    }
    catch (err) {
        throw new Error('Failed to decrypt data: ' + err.message);
    }
}
