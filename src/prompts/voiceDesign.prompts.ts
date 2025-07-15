// New helper for building a natural-language voice description tuned to persona details

export interface PersonaLike {
  name: string;
  gender?: string;
  background?: string;
  traits?: any;
  description?: string;
}

/**
 * Build a descriptive prompt for ElevenLabs Voice Design so the resulting voice
 * matches the persona's demographic and regional background.
 * We include:
 *   • gender / age hint ("male adult", "female young adult", etc.)
 *   • a regional accent cue derived from background/location keywords
 *   • notable traits or personality adjectives
 *   • an overall style phrase
 */
export function buildVoiceDesignDescription(persona: PersonaLike): string {
  // Gender and age
  const genderWord = persona.gender ? persona.gender.toLowerCase() : 'adult';
  const demographic = `${genderWord} adult`;

  // Region / accent (very naive extraction of first meaningful token in background)
  let accent = '';
  if (persona.background) {
    const token = persona.background.split(/[,.;()]/)[0].trim();
    if (token) accent = `with a ${token} accent`;
  }

  // Traits / personality
  let traitSentence = '';
  if (persona.traits) {
    const traitList = typeof persona.traits === 'string'
      ? persona.traits
      : Array.isArray(persona.traits)
        ? persona.traits.join(', ')
        : Object.values(persona.traits).join(', ');
    if (traitList) traitSentence = `, ${traitList}`;
  }

  const descriptionSentence = `A ${demographic} ${accent}${traitSentence}`.replace(/\s+/g, ' ').trim();

  // Ensure minimum length (ElevenLabs requires ≥20 chars)
  if (descriptionSentence.length < 20 && persona.description) {
    return `${descriptionSentence}. ${persona.description}`;
  }

  return descriptionSentence;
} 