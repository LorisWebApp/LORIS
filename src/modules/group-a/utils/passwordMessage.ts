/**
 * Turns Supabase's long "weak password" error into a short, friendly message.
 * Supabase's own text lists every allowed character, which is hard to read.
 */
export function friendlyPasswordError(message: string): string {
  if (/password should contain at least one character of each/i.test(message)) {
    return 'Your password needs a lowercase letter, an uppercase letter, a number and a symbol (for example ! @ # $).'
  }
  if (/password should be at least|at least \d+ characters/i.test(message)) {
    return 'Your password must be at least 8 characters long.'
  }
  if (/password.*(weak|easy to guess|pwned|compromised)/i.test(message)) {
    return 'That password is too easy to guess. Please choose a different one.'
  }
  if (/new password should be different/i.test(message)) {
    return 'Your new password must be different from your current one.'
  }
  return message
}
