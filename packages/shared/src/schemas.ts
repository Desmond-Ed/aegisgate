import { z } from 'zod';
import { VIRTUAL_MODEL_IDS } from './models.js';

export const ChatMessageRoleSchema = z.enum(['system', 'user', 'assistant']);

export const ChatMessageSchema = z.object({
  role: ChatMessageRoleSchema,
  content: z.string().min(1).max(100_000),
  name: z.string().max(64).optional(),
});

export const ChatCompletionRequestSchema = z.object({
  model: z.enum(VIRTUAL_MODEL_IDS as [string, ...string[]]).default('aegis/balanced'),
  messages: z.array(ChatMessageSchema).min(1).max(100),
  temperature: z.number().min(0).max(2).optional().default(0.2),
  top_p: z.number().min(0).max(1).optional(),
  max_tokens: z.number().int().min(1).max(16_384).optional(),
  stream: z.boolean().optional().default(false),
  stop: z.union([z.string(), z.array(z.string()).max(4)]).optional(),
  user: z.string().max(128).optional(),
});

export type ChatMessage = z.infer<typeof ChatMessageSchema>;
export type ChatCompletionRequestInput = z.input<typeof ChatCompletionRequestSchema>;
export type ChatCompletionRequest = z.infer<typeof ChatCompletionRequestSchema>;
