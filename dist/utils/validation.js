"use strict";
// Utility functions for validation and formatting
Object.defineProperty(exports, "__esModule", { value: true });
exports.validatePassword = validatePassword;
exports.capitalizeName = capitalizeName;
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
 * Capitalizes the first letter of a name and lowercases the rest.
 * @param name - The name string to capitalize
 * @returns string
 */
function capitalizeName(name) {
    if (!name)
        return '';
    return name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
}
