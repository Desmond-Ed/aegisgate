import { describe, expect, it } from 'vitest';
import {
  EphemeralPiiSession,
  StreamingTokenRehydrator,
  createSseRehydrationStream,
  isValidLuhn,
  rehydrateText,
} from '../src/pii/index.js';

describe('Deterministic PII Scrubber & Rehydrator', () => {
  it('validates credit card numbers with Luhn checksum', () => {
    expect(isValidLuhn('4532-0151-1283-0366')).toBe(true);
    expect(isValidLuhn('4532-0151-1283-0367')).toBe(false);
    expect(isValidLuhn('0000000000000000')).toBe(false);
  });

  it('redacts emails, phones, SSN/NIN, credit cards, IPs, and API keys deterministically', () => {
    const session = new EphemeralPiiSession();
    const input = [
      'Patient email: john@clinic.org (confirm john@clinic.org).',
      'Phone: +2348012345678 and backup (555) 234-5678.',
      'SSN: 123-45-6789 and NIN: 12345678901.',
      'Card: 4532-0151-1283-0366 (fake: 1234-5678-9012-3456).',
      'Server IP: 192.168.1.42 and IPv6 2001:0db8:85a3:0000:0000:8a2e:0370:7334.',
      'Key: sk-proj-abc123XYZ78901234567890.',
    ].join(' ');

    const result = session.scrubText(input);

    expect(result.redactedText).not.toContain('john@clinic.org');
    expect(result.redactedText).not.toContain('+2348012345678');
    expect(result.redactedText).not.toContain('(555) 234-5678');
    expect(result.redactedText).not.toContain('123-45-6789');
    expect(result.redactedText).not.toContain('4532-0151-1283-0366');
    expect(result.redactedText).not.toContain('192.168.1.42');
    expect(result.redactedText).not.toContain('sk-proj-abc123XYZ78901234567890');

    // Deterministic reuse for repeated john@clinic.org
    expect(result.redactedText).toContain('Patient email: [PII_EMAIL_1] (confirm [PII_EMAIL_1]).');
    expect(result.redactedText).toContain('[PII_PHONE_1]');
    expect(result.redactedText).toContain('[PII_PHONE_2]');
    expect(result.redactedText).toContain('[PII_CREDIT_CARD_1]');
    // Invalid Luhn card should NOT be flagged as CREDIT_CARD
    expect(result.redactedText).toContain('1234-5678-9012-3456');

    // Round-trip rehydration restores exact original string
    const rehydrated = rehydrateText(result.redactedText, session.getPlaceholderMap());
    expect(rehydrated).toBe(input);
  });

  it('executes in linear time on adversarial ReDoS payloads', () => {
    const session = new EphemeralPiiSession();
    const evilPayload = `${'a'.repeat(5000)}@${'b'.repeat(5000)} ${'9'.repeat(5000)} ${'1234-'.repeat(1000)}`;

    const start = performance.now();
    session.scrubText(evilPayload);
    const elapsedMs = performance.now() - start;

    // Must stay far below edge CPU budget even on pathological 20KB inputs
    expect(elapsedMs).toBeLessThan(50);
  });

  it('rehydrates split placeholders across streaming token boundaries', () => {
    const map = new Map<string, string>([
      ['[PII_EMAIL_1]', 'john@clinic.org'],
      ['[PII_PHONE_1]', '+2348012345678'],
    ]);

    const rehydrator = new StreamingTokenRehydrator(map);
    const chunks = ['Hello ', '[PII_EM', 'AIL_1]', ', call ', '[PII_', 'PHONE_1]', ' now.'];
    let assembled = '';
    for (const chunk of chunks) {
      assembled += rehydrator.push(chunk);
    }
    assembled += rehydrator.flush();

    expect(assembled).toBe('Hello john@clinic.org, call +2348012345678 now.');
  });

  it('rehydrates split tokens inside OpenAI SSE streams', async () => {
    const map = new Map<string, string>([['[PII_EMAIL_1]', 'alice@hospital.org']]);
    const encoder = new TextEncoder();

    const sseChunks = [
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', created: 1, model: 'test', choices: [{ index: 0, delta: { content: 'Contact [PII_EM' }, finish_reason: null }] })}\n\n`,
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', created: 1, model: 'test', choices: [{ index: 0, delta: { content: 'AIL_1] today.' }, finish_reason: null }] })}\n\n`,
      'data: [DONE]\n\n',
    ];

    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of sseChunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    });

    const output = createSseRehydrationStream(source, map);
    const reader = output.getReader();
    const decoder = new TextDecoder();
    let fullSse = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      fullSse += decoder.decode(value, { stream: true });
    }

    expect(fullSse).toContain('alice@hospital.org');
    expect(fullSse).not.toContain('[PII_EMAIL_1]');
  });
});
