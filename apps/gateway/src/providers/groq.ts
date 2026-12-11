import { OpenAICompatibleAdapter } from './openaiCompatible.js';

export function createGroqAdapter(apiKey?: string, fetchFn?: typeof fetch) {
  return new OpenAICompatibleAdapter({
    provider: 'groq',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    apiKey,
    fetchFn,
  });
}
