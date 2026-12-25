import { OPS_TIMEZONE } from '../utils/timezone';

/**
 * O Render roda em UTC. Sem isto, "hoje" virava às 21h da Bahia: retorno previsto para
 * o próprio dia aparecia como atrasado à noite e os relatórios saíam 3 horas adiantados.
 * Precisa ser o primeiro import do index.ts. Uma TZ definida no ambiente vence.
 */
process.env.TZ ||= OPS_TIMEZONE;
