/**
 * IP de quem chamou, para os limites de tentativas. O começo do x-forwarded-for pode ser
 * inventado pelo cliente; o Cloudflare, que fica na frente do Render, sobrescreve o cf-connecting-ip.
 */
export function clientIp(headers: Record<string, unknown>, fallback?: string): string {
  const first = (value: unknown) => String((Array.isArray(value) ? value[0] : value) ?? '').split(',')[0].trim();
  return first(headers['cf-connecting-ip']) || first(headers['x-forwarded-for']) || fallback || 'unknown';
}
