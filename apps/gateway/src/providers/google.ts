import { OpenAICompatibleAdapter } from './openaiCompatible.js';

export function createGoogleAdapter(apiKey?: string, fetchFn?: typeof fetch) {
  return new OpenAICompatibleAdapter({
    provider: 'google',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    apiKey,
    fetchFn,
  });
}
