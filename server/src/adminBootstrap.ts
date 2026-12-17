/*
 * Creating an administrator from the environment (ADMIN_EMAIL / ADMIN_PASSWORD).
 * There is deliberately no built-in default password: a store started without one simply
 * doesn't create an admin, instead of creating one anyone could guess.
 */

export const MIN_ADMIN_PASSWORD_LENGTH = 12;

/** Why this password can't be used to create an admin, or null when it can. */
export function adminPasswordProblem(password: string | undefined): string | null {
  if (!password) return 'ADMIN_PASSWORD is not set';
  if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    return `ADMIN_PASSWORD must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters`;
  }
  return null;
}
