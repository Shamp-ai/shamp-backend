import OpenAI from 'openai';
import Persona from '../models/persona.model';
import BatchPersona from '../models/batchPersona.model';
import { personaBatchPrompt } from '../prompts/personaBatch.prompts';
import mongoose from 'mongoose';
import { DicebearService } from './dicebear.service';
import { CloudinaryService } from './cloudinary.service';
import { OpenAIImageService } from './openaiImage.service';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

export async function generateBatchPersona({
  count,
  targetAudience,
  diversity,
  requiredFields = ["name", "description"],
  additionalContext,
  name,
  description,
  createdBy,
  workspace,
}: {
  count: number;
  targetAudience?: string;
  diversity?: Record<string, boolean>;
  requiredFields?: string[];
  additionalContext?: string;
  name: string;
  description?: string;
  createdBy: mongoose.Types.ObjectId;
  workspace: mongoose.Types.ObjectId;
}) {
  try {
    // 1. Build the prompt
    const prompt = personaBatchPrompt({
      count,
      targetAudience,
      diversity,
      requiredFields,
      additionalContext,
    });

    // 2. Call the LLM
    const completion = await openai.chat.completions.create({
      model: 'gpt-4.1',
      messages: [{ role: 'system', content: prompt }],
      max_tokens: 2000,
      temperature: 0.7,
    });
    const llmRaw = completion.choices[0].message.content || '';

    // 3. Parse the personas
    let personas: any[] = [];
    try {
      personas = JSON.parse(llmRaw);
    } catch (err) {
      // Try to extract JSON array if extra text is present
      const jsonStart = llmRaw.indexOf('[');
      const jsonEnd = llmRaw.lastIndexOf(']');
      if (jsonStart !== -1 && jsonEnd !== -1) {
        personas = JSON.parse(llmRaw.slice(jsonStart, jsonEnd + 1));
      } else {
        throw new Error('Failed to parse LLM output as JSON array.');
      }
    }

    // 4. Validate and save each persona (with avatar)
    const required = requiredFields;
    const personaDocs = [];
    for (const persona of personas) {
      // Ensure required fields are present
      for (const field of required) {
        if (!persona[field]) {
          throw new Error(`Persona missing required field: ${field}`);
        }
      }
      // Generate avatar using OpenAI with DiceBear fallback
      let avatarUrl = '';
      try {
        const avatarBuffer = await OpenAIImageService.generateAvatarBuffer(persona);
        avatarUrl = await CloudinaryService.uploadAvatarBuffer(
          avatarBuffer,
          persona.name.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now(),
          'jpg'
        );
      } catch (imageErr) {
        console.error('OpenAI avatar generation failed, falling back to DiceBear:', imageErr);
        try {
          const avatarSvg = await DicebearService.generateAvatarSvg(persona);
          avatarUrl = await CloudinaryService.uploadAvatarSvg(
            avatarSvg,
            persona.name.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now()
          );
        } catch (uploadErr) {
          avatarUrl = '';
        }
      }
      // Save persona with avatarUrl
      const personaDoc = await Persona.create({
        ...persona,
        createdBy,
        workspace,
        avatarUrl,
      });
      personaDocs.push(personaDoc);
    }

    // 5. Create BatchPersona document
    const batchPersona = await BatchPersona.create({
      name,
      description,
      personas: personaDocs.map(p => p._id),
      generationParams: { count, targetAudience, diversity, requiredFields, additionalContext },
      createdBy,
      workspace,
    });

    return batchPersona;
  } catch (err) {
    console.error('Batch persona generation error:', err);
    throw err;
  }
} 