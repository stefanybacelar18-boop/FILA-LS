import { PrismaClient } from '@prisma/client';
import { withInsensitiveContains } from './text-search';
import { normalizePrismaDatabaseUrl, relationLoadStrategyForUrl } from './database-url';

const datasourceUrl = normalizePrismaDatabaseUrl(process.env.DATABASE_URL);
const relationLoadStrategy = relationLoadStrategyForUrl(datasourceUrl);

if (datasourceUrl && process.env.NODE_ENV === 'production') {
  const safe = datasourceUrl.replace(/:[^:@/]+@/, ':****@');
  console.log(`Prisma DATABASE_URL: ${safe} · relations=${relationLoadStrategy}`);
}

const isPostgres = /^postgres(ql)?:/i.test(datasourceUrl ?? '');

const FIND_OPS = new Set([
  'findMany',
  'findFirst',
  'findUnique',
  'findFirstOrThrow',
  'findUniqueOrThrow',
]);

/**
 * Cada ida ao banco (Render ↔ Supabase SP) leva ~300 ms; o padrão do Prisma (5 s por
 * transação) estourava ao abrir viagem do Chronus ("Transaction already closed").
 */
export const TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const;

const base = new PrismaClient({
  ...(datasourceUrl ? { datasources: { db: { url: datasourceUrl } } } : {}),
  transactionOptions: TRANSACTION_OPTIONS,
});

/**
 * No Postgres (Render↔Supabase SP) cada `include` virava várias idas ao banco (~300 ms cada).
 * `join` busca relações num SQL só. No SQLite o client rejeita o argumento — não injetar.
 * Cast para PrismaClient: o client estendido quebra o tipo de `$transaction`.
 */
export const prisma = base.$extends({
  query: {
    $allModels: {
      async $allOperations({ operation, args, query }) {
        if (FIND_OPS.has(operation) && args && typeof args === 'object') {
          const next = args as { relationLoadStrategy?: 'join' | 'query' };
          // SQLite rejects relationLoadStrategy (unknown argument). Only inject on Postgres.
          if (!next.relationLoadStrategy && relationLoadStrategy === 'join') {
            next.relationLoadStrategy = 'join';
          }
        }
        if (isPostgres && args && typeof args === 'object' && 'where' in args) {
          const filtered = args as { where?: unknown };
          filtered.where = withInsensitiveContains(filtered.where);
        }
        return query(args);
      },
    },
  },
}) as unknown as PrismaClient;
