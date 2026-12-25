import { Role } from '../types/enums';

/**
 * O Empilhador só usa a Fila e Docas e a própria conta. Fica num lugar só, para que
 * qualquer rota nova já nasça fechada para ele.
 */
export function roleCanReach(role: string, url: string): boolean {
  if (role !== Role.EMPILHADOR) return true;
  const path = url.split('?')[0];
  return ['/api/dock', '/api/auth'].some((base) => path === base || path.startsWith(`${base}/`));
}
