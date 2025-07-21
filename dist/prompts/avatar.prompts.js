"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.personaAvatarPrompt = void 0;
const personaAvatarPrompt = (persona) => {
    const genderNormalized = (persona.gender || '').toLowerCase();
    const genderPhrase = genderNormalized
        ? ['prefer not to say', 'prefer not say', 'prefer not tos', 'prefernottosay', 'prefernotsay'].includes(genderNormalized)
            ? 'androgynous person with minimal gender markers'
            : persona.gender
        : 'unspecified gender';
    const traitsText = persona.traits
        ? typeof persona.traits === 'string'
            ? persona.traits
            : JSON.stringify(persona.traits)
        : '';
    const backgroundText = persona.background ?? '';
    return `Create a minimal, flat-illustration avatar portrait reminiscent of Notion's onboarding illustrations.\n\nStyle guidelines:\n- Transparent background (PNG with alpha), no shapes or colours behind the character.\n- 1:1 square canvas, 1024×1024 pixels.\n- Simplified head-and-shoulders subject, centred.\n- Rounded shapes, subtle gradients, no harsh outlines.\n- Friendly neutral facial expression.\n\nPersona details to reflect in appearance (colour palette, hairstyle, accessories):\nName: ${persona.name}.\nGender: ${genderPhrase}.\nTraits or keywords: ${traitsText}.\nBackground context: ${backgroundText}.\n\nReturn only the final illustration on a transparent background.`;
};
exports.personaAvatarPrompt = personaAvatarPrompt;
