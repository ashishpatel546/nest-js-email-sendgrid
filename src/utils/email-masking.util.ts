/**
 * Masks an email address for logging, e.g. `john.doe@example.com` -> `jo******oe@e****e.com`.
 * Never throws: values that are not a well-formed address (no `@`, empty parts, non-strings)
 * are replaced with `***` so invalid input still reaches validation and gets a 400.
 */
function maskEmail(email: unknown): string {
  if (typeof email !== 'string') return '***';
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1) return '***';

  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const maskedLocal =
    local.length > 3
      ? `${local.slice(0, 2)}******${local.slice(-2)}`
      : local.replace(/./g, '*');

  const [first, ...rest] = domain.split('.');
  const maskedFirst = first ? `${first[0]}****${first.slice(-1)}` : '****';
  const maskedDomain = rest.length ? `${maskedFirst}.${rest.join('.')}` : maskedFirst;
  return `${maskedLocal}@${maskedDomain}`;
}

export function maskEmailList(
  emails: string | string[] | undefined | null,
  shouldMask: boolean
): string[] {
  // Normalize input to an array
  const emailArray =
    emails === undefined || emails === null
      ? []
      : Array.isArray(emails)
      ? emails
      : [emails];

  // Mask emails if `shouldMask` is true, otherwise return original
  return emailArray.map((email) => (shouldMask ? maskEmail(email) : email));
}
