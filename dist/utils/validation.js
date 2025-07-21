"use strict";
// Utility functions for validation and formatting
Object.defineProperty(exports, "__esModule", { value: true });
exports.validatePassword = validatePassword;
exports.capitalizeName = capitalizeName;
exports.validateUrl = validateUrl;
exports.validateEmail = validateEmail;
/**
 * Validates a password to ensure it is at least 8 characters and includes lowercase, uppercase, number, and special character.
 * @param password - The password string to validate
 * @returns boolean
 */
function validatePassword(password) {
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]).{8,}$/;
    return passwordRegex.test(password);
}
/**
 * Capitalizes the first letter of every word and lowercases the rest.
 * @param name - The name string to capitalize
 * @returns string
 */
function capitalizeName(name) {
    if (!name)
        return '';
    return name
        .split(' ')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
        .join(' ');
}
/**
 * Validates a URL to ensure it is a valid HTTP/HTTPS URL.
 * @param url - The URL string to validate
 * @returns boolean
 */
function validateUrl(url) {
    try {
        const parsed = new URL(url);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    }
    catch {
        return false;
    }
}
/**
 * Validate email address format (simple RFC-5322 compliant regex)
 */
function validateEmail(email) {
    const emailRegex = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
    return emailRegex.test(email);
}
