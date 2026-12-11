const PLACEHOLDER_REGEX = /\[PII_[A-Z0-9_]+_\d+\]/g;
const MAX_PLACEHOLDER_PREFIX_LEN = 32;

/**
 * Re-substitutes `[PII_<CATEGORY>_<N>]` placeholders in a complete string.
 */
export function rehydrateText(
  text: string,
  placeholderMap: ReadonlyMap<string, string>
): string {
  if (!text || placeholderMap.size === 0) return text;
  return text.replace(PLACEHOLDER_REGEX, (token) => placeholderMap.get(token) ?? token);
}

/**
 * Finds the index of a potential partial `[PII_...` token at the tail of `text`
 * so streaming chunks split across token boundaries (e.g. `[PII_EM` + `AIL_1]`)
 * are held in a tiny rolling buffer until the closing `]` arrives.
 */
function findTrailingPartialPlaceholderIndex(text: string): number {
  const startSearch = Math.max(0, text.length - MAX_PLACEHOLDER_PREFIX_LEN);
  const bracketIdx = text.lastIndexOf('[');
  if (bracketIdx < startSearch) return -1;

  const tail = text.slice(bracketIdx);
  // If there's already a closing bracket, it's not an incomplete token
  if (tail.includes(']')) return -1;

  // Check if tail is a valid prefix of `[PII_<UPPER/DIGIT/_>_<DIGIT>]`
  if (/^\[(?:P(?:I(?:I(?:_[A-Z0-9_]*)?)?)?)?$/.test(tail)) {
    return bracketIdx;
  }
  return -1;
}

/**
 * Stateful rolling buffer for rehydrating arbitrary text delta chunks.
 */
export class StreamingTokenRehydrator {
  private buffer = '';

  constructor(private readonly placeholderMap: ReadonlyMap<string, string>) {}

  push(chunk: string): string {
    if (!chunk || this.placeholderMap.size === 0) return chunk;

    const combined = this.buffer + chunk;
    const partialIdx = findTrailingPartialPlaceholderIndex(combined);

    if (partialIdx !== -1) {
      const safeToEmit = combined.slice(0, partialIdx);
      this.buffer = combined.slice(partialIdx);
      return rehydrateText(safeToEmit, this.placeholderMap);
    }

    this.buffer = '';
    return rehydrateText(combined, this.placeholderMap);
  }

  flush(): string {
    if (!this.buffer) return '';
    const remaining = this.buffer;
    this.buffer = '';
    return rehydrateText(remaining, this.placeholderMap);
  }
}

/**
 * Wraps an OpenAI-formatted SSE `ReadableStream<Uint8Array>` and rehydrates
 * `choices[0].delta.content` across split SSE chunks without buffering the whole stream.
 */
export function createSseRehydrationStream(
  source: ReadableStream<Uint8Array>,
  placeholderMap: ReadonlyMap<string, string>
): ReadableStream<Uint8Array> {
  if (placeholderMap.size === 0) return source;

  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const rehydrator = new StreamingTokenRehydrator(placeholderMap);
  let sseLineBuffer = '';

  const transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      sseLineBuffer += decoder.decode(chunk, { stream: true });
      const lines = sseLineBuffer.split('\n');
      sseLineBuffer = lines.pop() ?? '';

      for (const line of lines) {
        const processed = processSseLine(line, rehydrator);
        if (processed !== null) {
          controller.enqueue(encoder.encode(`${processed}\n`));
        }
      }
    },
    flush(controller) {
      sseLineBuffer += decoder.decode();
      if (sseLineBuffer.length > 0) {
        const processed = processSseLine(sseLineBuffer, rehydrator);
        if (processed !== null) {
          controller.enqueue(encoder.encode(`${processed}\n`));
        }
      }
      const leftover = rehydrator.flush();
      if (leftover.length > 0) {
        const finalChunk = JSON.stringify({
          id: 'aegis-rehydrate-flush',
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: 'aegis',
          choices: [{ index: 0, delta: { content: leftover }, finish_reason: null }],
        });
        controller.enqueue(encoder.encode(`data: ${finalChunk}\n\n`));
      }
    },
  });

  return source.pipeThrough(transform);
}

function processSseLine(line: string, rehydrator: StreamingTokenRehydrator): string | null {
  const trimmed = line.trimEnd();
  if (!trimmed.startsWith('data:')) {
    return line;
  }

  const payload = trimmed.slice(5).trim();
  if (payload === '[DONE]') {
    const flushed = rehydrator.flush();
    if (flushed.length > 0) {
      const flushChunk = JSON.stringify({
        id: 'aegis-rehydrate-flush',
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model: 'aegis',
        choices: [{ index: 0, delta: { content: flushed }, finish_reason: null }],
      });
      return `data: ${flushChunk}\n\ndata: [DONE]`;
    }
    return line;
  }

  try {
    const parsed = JSON.parse(payload) as {
      choices?: Array<{ delta?: { content?: string } }>;
    };
    const delta = parsed.choices?.[0]?.delta;
    if (delta && typeof delta.content === 'string') {
      delta.content = rehydrator.push(delta.content);
      return `data: ${JSON.stringify(parsed)}`;
    }
  } catch {
    // Pass through unparseable lines unchanged
  }

  return line;
}
