import type { ChatMessage, PiiCategory, PiiMatch, PiiScrubResult } from '@aegisgate/shared';

interface DetectorRule {
  category: PiiCategory;
  /** Strictly linear-time, ReDoS-safe regex with bounded quantifiers */
  pattern: RegExp;
  validate?: (candidate: string) => boolean;
}

/**
 * Luhn checksum validation for credit/debit card numbers (13-19 digits).
 */
export function isValidLuhn(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  if (/^(\d)\1+$/.test(digits)) return false;

  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (shouldDouble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function isValidIpv4(candidate: string): boolean {
  const parts = candidate.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (p.length === 0 || p.length > 3) return false;
    const n = Number(p);
    return Number.isInteger(n) && n >= 0 && n <= 255;
  });
}

/**
 * Ordered from most specific to most general so tokens like JWTs, API keys,
 * emails, and credit cards are matched before generic phone/number patterns.
 * All patterns avoid nested quantifiers to guarantee O(n) execution time.
 */
const DETECTOR_RULES: readonly DetectorRule[] = [
  {
    category: 'SECRET_KEY',
    // JWTs (header.payload.signature) or common API key prefixes (OpenAI, Google, Groq, OpenRouter, AWS, GitHub)
    pattern:
      /\b(?:eyJ[A-Za-z0-9_-]{8,128}\.eyJ[A-Za-z0-9_-]{8,256}\.[A-Za-z0-9_-]{8,128}|(?:sk-or-v1-|sk-proj-|sk-|gsk_|AIza|ghp_|AKIA)[A-Za-z0-9_-]{16,128})\b/g,
  },
  {
    category: 'EMAIL',
    pattern: /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,128}\.[A-Za-z]{2,24}\b/g,
  },
  {
    category: 'CREDIT_CARD',
    // 13 to 19 digits optionally separated by single spaces or hyphens
    pattern: /\b(?:\d[ -]?){12,18}\d\b/g,
    validate: isValidLuhn,
  },
  {
    category: 'SSN_NIN',
    // US SSN (XXX-XX-XXXX) or explicit NIN/SSN labeled 9-11 digit IDs
    pattern: /\b(?:\d{3}-\d{2}-\d{4}|(?:NIN|SSN)[:#\s-]{1,3}\d{9,11})\b/gi,
  },
  {
    category: 'IPV6',
    // Full or compressed IPv6 addresses (at least 2 colons with hex groups)
    pattern:
      /\b(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}\b|\b(?:[0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{1,4}){0,5}\b/g,
  },
  {
    category: 'IPV4',
    pattern: /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g,
    validate: isValidIpv4,
  },
  {
    category: 'PHONE',
    // International E.164 (+2348012345678, +1-555-123-4567) or formatted local phone ((555) 123-4567, 555-123-4567)
    pattern:
      /(?:\+\d{1,3}[\s.-]?\d{2,4}[\s.-]?\d{3,4}[\s.-]?\d{3,5}|\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b)/g,
    validate: (candidate) => {
      const digits = candidate.replace(/\D/g, '');
      return digits.length >= 10 && digits.length <= 15;
    },
  },
];

interface RawSpan {
  start: number;
  end: number;
  value: string;
  category: PiiCategory;
}

/**
 * Ephemeral, per-request PII scrubbing session.
 * Holds the reverse placeholder -> original map ONLY in request memory.
 * Never serialize this class to Redis, Postgres, or logs.
 */
export class EphemeralPiiSession {
  private readonly valueToPlaceholder = new Map<string, string>();
  private readonly placeholderToValue = new Map<string, string>();
  private readonly categoryCounters = new Map<PiiCategory, number>();
  private readonly detectedCategories = new Set<PiiCategory>();
  private totalRedacted = 0;

  private getOrCreatePlaceholder(category: PiiCategory, rawValue: string): string {
    const key = `${category}::${rawValue}`;
    const existing = this.valueToPlaceholder.get(key);
    if (existing) return existing;

    const nextCount = (this.categoryCounters.get(category) ?? 0) + 1;
    this.categoryCounters.set(category, nextCount);
    const placeholder = `[PII_${category}_${nextCount}]`;

    this.valueToPlaceholder.set(key, placeholder);
    this.placeholderToValue.set(placeholder, rawValue);
    this.detectedCategories.add(category);
    return placeholder;
  }

  scrubText(input: string): PiiScrubResult {
    if (!input) {
      return { redactedText: input, matches: [], categories: [], count: 0 };
    }

    const candidates: RawSpan[] = [];
    for (const rule of DETECTOR_RULES) {
      rule.pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rule.pattern.exec(input)) !== null) {
        const value = match[0];
        if (!value) {
          rule.pattern.lastIndex += 1;
          continue;
        }
        if (rule.validate && !rule.validate(value)) {
          continue;
        }
        candidates.push({
          start: match.index,
          end: match.index + value.length,
          value,
          category: rule.category,
        });
      }
    }

    if (candidates.length === 0) {
      return { redactedText: input, matches: [], categories: [], count: 0 };
    }

    // Sort by start offset ascending; prefer longer match on ties
    candidates.sort((a, b) => a.start - b.start || b.end - a.end);

    // Resolve overlaps greedily
    const nonOverlapping: RawSpan[] = [];
    let cursor = 0;
    for (const span of candidates) {
      if (span.start >= cursor) {
        nonOverlapping.push(span);
        cursor = span.end;
      }
    }

    const matches: PiiMatch[] = [];
    const localCategories = new Set<PiiCategory>();
    let out = '';
    let lastIndex = 0;

    for (const span of nonOverlapping) {
      out += input.slice(lastIndex, span.start);
      const placeholder = this.getOrCreatePlaceholder(span.category, span.value);
      out += placeholder;
      lastIndex = span.end;

      matches.push({
        category: span.category,
        placeholder,
        start: span.start,
        end: span.end,
      });
      localCategories.add(span.category);
      this.totalRedacted += 1;
    }

    out += input.slice(lastIndex);

    return {
      redactedText: out,
      matches,
      categories: Array.from(localCategories),
      count: matches.length,
    };
  }

  scrubMessages(messages: ChatMessage[]): ChatMessage[] {
    return messages.map((msg) => ({
      ...msg,
      content: this.scrubText(msg.content).redactedText,
    }));
  }

  getPlaceholderMap(): ReadonlyMap<string, string> {
    return this.placeholderToValue;
  }

  getRedactedCount(): number {
    return this.totalRedacted;
  }

  getCategories(): PiiCategory[] {
    return Array.from(this.detectedCategories);
  }
}
