/**
 * Limite de tentativas de login erradas (em memória, por IP + e-mail).
 * Depois de MAX_FAILURES erros em WINDOW_MS, bloqueia novas tentativas até a janela vencer.
 * Login certo zera o contador.
 */
export const LOGIN_MAX_FAILURES = 10;
export const LOGIN_WINDOW_MS = 15 * 60_000;

type Entry = { failures: number; resetAt: number };

export function createLoginLimiter(
  maxFailures = LOGIN_MAX_FAILURES,
  windowMs = LOGIN_WINDOW_MS,
  now: () => number = Date.now,
) {
  const entries = new Map<string, Entry>();

  function live(key: string): Entry | undefined {
    const entry = entries.get(key);
    if (entry && now() > entry.resetAt) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  }

  return {
    isBlocked(key: string): boolean {
      const entry = live(key);
      return !!entry && entry.failures >= maxFailures;
    },
    registerFailure(key: string): void {
      const entry = live(key);
      if (entry) entry.failures += 1;
      else entries.set(key, { failures: 1, resetAt: now() + windowMs });
      if (entries.size > 10_000) {
        for (const [k, e] of entries) if (now() > e.resetAt) entries.delete(k);
      }
    },
    reset(key: string): void {
      entries.delete(key);
    },
  };
}

export function clientIp(headers: Record<string, unknown>, fallback?: string): string {
  const forwarded = headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return String(raw || fallback || 'unknown')
    .split(',')[0]
    .trim();
}
