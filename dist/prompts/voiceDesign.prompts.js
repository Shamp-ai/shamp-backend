"use strict";
// New helper for building a natural-language voice description tuned to persona details
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildVoiceDesignDescription = buildVoiceDesignDescription;
/**
 * Build a descriptive prompt for ElevenLabs Voice Design so the resulting voice
 * matches the persona's demographic and regional background.
 * We include:
 *   • gender / age hint ("male adult", "female young adult", etc.)
 *   • a regional accent cue derived from background/location keywords
 *   • notable traits or personality adjectives
 *   • an overall style phrase
 */
function buildVoiceDesignDescription(persona) {
    // Gender and age
    const genderWord = persona.gender ? persona.gender.toLowerCase() : 'adult';
    const demographic = `${genderWord} adult`;
    // Region / accent (very naive extraction of first meaningful token in background)
    let accent = '';
    if (persona.background) {
        const token = persona.background.split(/[,.;()]/)[0].trim();
        if (token)
            accent = `with a ${token} accent`;
    }
    // Fallback: try to derive accent from the persona name, e.g. "Olivia (Australian)" or "Juan - Mexican"
    if (!accent && persona.name) {
        // Look for parentheses first: "Name (Accent)"
        const parenMatch = persona.name.match(/\(([^)]+)\)/);
        let tokenFromName;
        if (parenMatch && parenMatch[1]) {
            tokenFromName = parenMatch[1].trim();
        }
        else {
            // Otherwise take the last segment after common separators
            const parts = persona.name.split(/[,-]/);
            if (parts.length > 1)
                tokenFromName = parts.pop()?.trim();
        }
        if (tokenFromName)
            accent = `with a ${tokenFromName} accent`;
    }
    // Traits / personality
    let traitSentence = '';
    if (persona.traits) {
        const traitList = typeof persona.traits === 'string'
            ? persona.traits
            : Array.isArray(persona.traits)
                ? persona.traits.join(', ')
                : Object.values(persona.traits).join(', ');
        if (traitList)
            traitSentence = `, ${traitList}`;
    }
    const descriptionSentence = `A ${demographic} ${accent}${traitSentence}`.replace(/\s+/g, ' ').trim();
    // Ensure minimum length (ElevenLabs requires ≥20 chars)
    if (descriptionSentence.length < 20 && persona.description) {
        return `${descriptionSentence}. ${persona.description}`;
    }
    // Cap length to 1000 characters (ElevenLabs limit)
    return descriptionSentence.slice(0, 1000);
}
