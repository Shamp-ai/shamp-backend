export const personaAvatarPrompt = (persona: {
  name: string;
  gender?: string;
  traits?: any;
  background?: string;
  description?: string;
  goals?: string[];
  frustrations?: string[];
  preferredDevices?: string[];
}): string => {
  const genderPhrase = persona.gender ? persona.gender : 'unspecified gender';
  const traitsText = persona.traits
    ? typeof persona.traits === 'string'
      ? persona.traits
      : JSON.stringify(persona.traits)
    : '';
  const backgroundText = persona.background ?? '';

  return `Create a minimal, flat-illustration avatar portrait reminiscent of Notion's onboarding illustrations.\n\nStyle guidelines:\n- 1:1 square canvas, 1024×1024 pixels.\n- Simplified head-and-shoulders subject, centred.\n- Soft pastel background without text or logos.\n- Rounded shapes, subtle gradients, no harsh outlines.\n- Friendly neutral facial expression.\n\nPersona details to reflect in appearance (colour palette, hairstyle, accessories):\nName: ${persona.name}.\nGender: ${genderPhrase}.\nTraits or keywords: ${traitsText}.\nBackground context: ${backgroundText}.\n\nReturn only the final illustration.`;
}; 