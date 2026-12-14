import { ApiError } from '../services/http';

export type FieldErrors = Record<string, string>;

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

/** Client-side hint only: align with the backend password policy once confirmed. */
export function validatePassword(password: string): string | null {
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }

  if (!/[a-z]/.test(password)) {
    return 'Password must contain at least one lowercase letter.';
  }

  if (!/[A-Z]/.test(password)) {
    return 'Password must contain at least one uppercase letter.';
  }

  if (!/[0-9]/.test(password)) {
    return 'Password must contain at least one number.';
  }

  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must contain at least one special character (e.g. @, # or !).';
  }

  return null;
}
export function validateConfirm(password: string, confirm: string): string | null {
  if (!confirm) return 'Confirm your password.';
  return password === confirm ? null : 'Passwords do not match.';
}

export function getErrorMessage(
  err: unknown,
  fallback = 'Something went wrong. Please try again.'
): string {
  const message =
    err instanceof Error ? err.message : '';

  // Replace Supabase's technical password-policy error.
  if (
    /password.*(should contain|at least one character of each|weak password)/i.test(message)
  ) {
    return 'Your password does not meet the security requirements. It must contain at least 8 characters, including an uppercase letter, a lowercase letter, a number and a special character.';
  }

  return message || fallback;
}
