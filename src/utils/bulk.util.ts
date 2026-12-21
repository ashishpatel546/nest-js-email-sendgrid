import { BadRequestException } from '@nestjs/common';
import type { MailDataRequired } from '@sendgrid/mail';

export type PersonalizationData = NonNullable<
  MailDataRequired['personalizations']
>[number];

export function toArray(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

export function toUnixSeconds(value: Date | number): number {
  if (value instanceof Date) {
    const ms = value.getTime();
    if (Number.isNaN(ms)) {
      throw new BadRequestException('Invalid sendAt date');
    }
    return Math.floor(ms / 1000);
  }
  if (!Number.isFinite(value)) {
    throw new BadRequestException('Invalid sendAt timestamp');
  }
  return Math.floor(value);
}

function countRecipients(p: PersonalizationData): number {
  const count = (v: unknown) =>
    v === undefined ? 0 : Array.isArray(v) ? v.length : 1;
  return count(p.to) + count(p.cc) + count(p.bcc);
}

/**
 * Greedily groups personalizations so that each group holds at most `maxRecipients`
 * recipients (to + cc + bcc) and at most `maxRecipients` personalizations.
 * @internal
 */
export function chunkPersonalizations(
  personalizations: PersonalizationData[],
  maxRecipients: number
): PersonalizationData[][] {
  const batches: PersonalizationData[][] = [];
  let current: PersonalizationData[] = [];
  let currentCount = 0;
  for (const p of personalizations) {
    const n = countRecipients(p);
    if (n > maxRecipients) {
      throw new BadRequestException(
        `A single recipient entry has ${n} addresses, exceeding the limit of ${maxRecipients} per request`
      );
    }
    if (current.length && currentCount + n > maxRecipients) {
      batches.push(current);
      current = [];
      currentCount = 0;
    }
    current.push(p);
    currentCount += n;
  }
  if (current.length) batches.push(current);
  return batches;
}
