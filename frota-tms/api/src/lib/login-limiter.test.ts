import { describe, expect, it } from 'vitest';
import { createLoginLimiter } from './login-limiter';
import { clientIp } from './client-ip';

describe('createLoginLimiter', () => {
  it('bloqueia depois do limite de erros e libera quando a janela vence', () => {
    let t = 0;
    const limiter = createLoginLimiter(3, 1000, () => t);
    const key = '1.2.3.4|lsl@.com';
    limiter.registerFailure(key);
    limiter.registerFailure(key);
    expect(limiter.isBlocked(key)).toBe(false);
    limiter.registerFailure(key);
    expect(limiter.isBlocked(key)).toBe(true);
    t = 1001;
    expect(limiter.isBlocked(key)).toBe(false);
  });

  it('login certo zera o contador', () => {
    const limiter = createLoginLimiter(2, 1000, () => 0);
    limiter.registerFailure('k');
    limiter.reset('k');
    limiter.registerFailure('k');
    expect(limiter.isBlocked('k')).toBe(false);
  });

  it('um IP bloqueado não afeta outro', () => {
    const limiter = createLoginLimiter(1, 1000, () => 0);
    limiter.registerFailure('a');
    expect(limiter.isBlocked('a')).toBe(true);
    expect(limiter.isBlocked('b')).toBe(false);
  });
});

describe('clientIp', () => {
  it('usa o primeiro IP do x-forwarded-for (Render)', () => {
    expect(clientIp({ 'x-forwarded-for': '9.9.9.9, 10.0.0.1' }, '127.0.0.1')).toBe('9.9.9.9');
    expect(clientIp({}, '127.0.0.1')).toBe('127.0.0.1');
  });
});
