import { extractPersonasPrompt } from '../prompts/persona.prompts';
import OpenAI from 'openai';
import pdfParse from 'pdf-parse';
import mammoth from 'mammoth';
import { parse as csvParse } from 'csv-parse/sync';

export async function extractPersonasFromFile(fileBuffer: Buffer, mimetype: string): Promise<any[]> {
  let documentText = '';
  if (mimetype === 'application/pdf') {
    const data = await pdfParse(fileBuffer);
    documentText = data.text;
  } else if (mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || mimetype === 'application/msword') {
    const result = await mammoth.extractRawText({ buffer: fileBuffer });
    documentText = result.value;
  } else if (mimetype === 'text/csv' || mimetype === 'application/csv' || mimetype === 'text/plain') {
    const csvString = fileBuffer.toString('utf-8');
    const records = csvParse(csvString, { columns: true, skip_empty_lines: true });
    // Convert to markdown table for LLM
    const headers = Object.keys(records[0] || {});
    const tableRows = [
      `| ${headers.join(' | ')} |`,
      `| ${headers.map(() => '---').join(' | ')} |`,
      ...records.map((row: Record<string, string>) => `| ${headers.map(h => (row[h] || '').replace(/\|/g, ' ')).join(' | ')} |`)
    ];
    documentText = tableRows.join('\n');
  } else {
    throw new Error('Unsupported file type');
  }

  // Call LLM for persona extraction
  const prompt = extractPersonasPrompt(documentText);
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });
  let llmRaw = '';
  let personas: any[] = [];
  try {
    const completion = await openai.chat.completions.create({
      model: 'gpt-4.1',
      messages: [{ role: 'system', content: prompt }],
      max_tokens: 1200,
      temperature: 0.2,
    });
    llmRaw = completion.choices[0].message.content || '';
    personas = JSON.parse(llmRaw);
  } catch (err) {
    try {
      const jsonStart = llmRaw.indexOf('[');
      const jsonEnd = llmRaw.lastIndexOf(']');
      if (jsonStart !== -1 && jsonEnd !== -1) {
        personas = JSON.parse(llmRaw.slice(jsonStart, jsonEnd + 1));
      } else {
        personas = [];
      }
    } catch (parseErr) {
      personas = [];
    }
    if (!personas.length) {
      throw new Error('Failed to extract personas from LLM output');
    }
  }
  if (!Array.isArray(personas) || !personas.length) {
    throw new Error('No personas found in document');
  }
  return personas;
}

// NOTE: You must install 'pdf-parse', 'mammoth', and 'csv-parse' for this service to work. 