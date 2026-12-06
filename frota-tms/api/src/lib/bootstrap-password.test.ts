import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootstrapPassword } from './bootstrap';

describe('bootstrapPassword', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('usa a variável de ambiente quando existe', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(bootstrapPassword(' segredo ', 'dev')).toBe('segredo');
  });

  it('em produção não usa senha fixa do código', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(bootstrapPassword(undefined, 'dev')).toBeNull();
    expect(bootstrapPassword('  ', 'dev')).toBeNull();
  });

  it('fora de produção mantém a senha local de desenvolvimento', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(bootstrapPassword(undefined, 'dev')).toBe('dev');
  });
});
