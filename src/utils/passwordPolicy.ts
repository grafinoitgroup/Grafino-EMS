export const MIN_PASSWORD_LENGTH = 8;

const MAX_NAME_BASE_LENGTH = 10;
const MIN_RANDOM_DIGITS = 4;

const TRIVIAL_PASSWORDS = new Set([
  'password',
  'password1',
  'password12',
  'password123',
  'passw0rd',
  'qwertyui',
  'qwerty12',
  'qwerty123',
  'admin123',
  'admin1234',
  'letmein1',
  'welcome1',
  '12345678',
  '123456789',
  '1234567890',
  '01234567',
  '87654321',
  '98765432',
  '00000000',
  '11111111',
  'abcdefgh',
]);

function getRandomDigit(): string {
  const arr = new Uint32Array(1);
  // Unbiased rejection sampling for 0..9 using CSPRNG
  const limit = Math.floor(0x100000000 / 10) * 10;
  let value = 0;
  do {
    globalThis.crypto.getRandomValues(arr);
    value = arr[0];
  } while (value >= limit);
  return String(value % 10);
}

function isPureSequential(value: string): boolean {
  if (value.length < 2) return false;
  let ascending = true;
  let descending = true;
  for (let i = 1; i < value.length; i++) {
    const diff = value.charCodeAt(i) - value.charCodeAt(i - 1);
    if (diff !== 1) ascending = false;
    if (diff !== -1) descending = false;
    if (!ascending && !descending) return false;
  }
  return ascending || descending;
}

/**
 * Validates that a password meets Grafino EMS's 8-character minimum policy
 * while blocking trivial all-same, sequential, or common dictionary passwords.
 */
export function validatePasswordStrength(pass: string): string | null {
  const trimmed = typeof pass === 'string' ? pass.trim() : '';
  if (trimmed.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }

  const lower = trimmed.toLowerCase();

  // Reject all identical characters (e.g., "aaaaaaaa", "11111111")
  if (/^(.)\1+$/.test(lower)) {
    return 'Password cannot consist of the same character repeated.';
  }

  // Reject pure ascending/descending sequences (e.g., "12345678", "87654321", "abcdefgh")
  if (isPureSequential(lower)) {
    return 'Password is too predictable. Avoid simple sequential patterns like 12345678.';
  }

  // Reject common trivial passwords
  if (TRIVIAL_PASSWORDS.has(lower)) {
    return 'Password is too common. Please choose a more distinctive password.';
  }

  return null;
}

function extractReadableNameBase(userName?: string): string {
  if (typeof userName !== 'string') return 'User';
  const match = userName.match(/[A-Za-z]+/);
  if (!match || !match[0]) return 'User';
  const rawWord = match[0].slice(0, MAX_NAME_BASE_LENGTH);
  return rawWord.charAt(0).toUpperCase() + rawWord.slice(1).toLowerCase();
}

/**
 * Generates a readable, name-based temporary password using CSPRNG digits.
 * Format: CapitalizedName.<digits> (e.g. "Malik.4829", "Ali.5921", "User.7314").
 * Always at least MIN_PASSWORD_LENGTH (8) characters and free of confusing symbols.
 */
export function generateSecureTempPassword(userName?: string): string {
  const base = extractReadableNameBase(userName);
  const digitsNeeded = Math.max(MIN_RANDOM_DIGITS, MIN_PASSWORD_LENGTH - (base.length + 1));

  let digits = '';
  for (let i = 0; i < digitsNeeded; i++) {
    digits += getRandomDigit();
  }

  return `${base}.${digits}`;
}

export const generateReadablePassword = generateSecureTempPassword;
