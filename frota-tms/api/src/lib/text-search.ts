/**
 * No Postgres, `contains` diferencia maiúsculas ("feira" não achava "FEIRA"); no SQLite, não.
 * Acrescenta mode: 'insensitive' em cada filtro de texto, para as duas bases se comportarem igual.
 */
export function withInsensitiveContains<T>(where: T): T {
  if (Array.isArray(where)) return where.map(withInsensitiveContains) as T;
  if (!where || typeof where !== 'object' || Object.getPrototypeOf(where) !== Object.prototype) return where;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(where)) out[key] = withInsensitiveContains(value);
  if (typeof out.contains === 'string' && out.mode === undefined) out.mode = 'insensitive';
  return out as T;
}
