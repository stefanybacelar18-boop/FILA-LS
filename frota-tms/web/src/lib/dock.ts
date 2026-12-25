import { useEffect } from 'react'

export type DockStatus =
  | 'EM_VIAGEM'
  | 'AGUARDANDO'
  | 'CHAMADO'
  | 'EM_DESCARGA'
  | 'AUSENTE'
  | 'FINALIZADO'
  | 'CANCELADO'

export type DockAction =
  | 'chegou'
  | 'chamar'
  | 'iniciar'
  | 'finalizar'
  | 'ausente'
  | 'voltar'
  | 'reabrir'
  | 'cancelar'

export interface DockEntry {
  id: string
  minuta: string
  driverName: string
  phone: string
  carrier: string
  vehicleType: 'CONVENCIONAL' | 'BITREM'
  tractorPlate: string
  trailerPlate: string
  trailerPlate2: string | null
  returnsRacks: boolean
  notes: string | null
  status: DockStatus
  priority: boolean
  /** Prioridade dada pelo sistema: a nota vence amanhã. */
  autoPriority: boolean
  motoCount: number | null
  earliestExpiry: string | null
  expiryDays: number | null
  dock: string | null
  arrivedAt: string | null
  calledAt: string | null
  unloadStartedAt: string | null
  finishedAt: string | null
  createdAt: string
}

export interface DockBoardData {
  waiting: DockEntry[]
  called: DockEntry[]
  unloading: DockEntry[]
  absent: DockEntry[]
  traveling: DockEntry[]
  finishedToday: DockEntry[]
}

export interface DriverDockView {
  token: string
  minuta: string
  driverName: string
  carrier: string
  tractorPlate: string
  trailerPlate: string
  status: DockStatus
  dock: string | null
  position: number | null
  arrivedAt: string | null
  calledAt: string | null
  finishedAt: string | null
}

export interface DockTvCard {
  id: string
  minuta: string
  plate: string
  carrier: string
  priority: boolean
  dock: string | null
}

export interface DockTvData {
  called: DockTvCard[]
  unloading: DockTvCard[]
  next: DockTvCard[]
  waitingCount: number
}

const TOKEN_KEY = 'frotatms-dock-token'

export function savedDockToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function saveDockToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // Sem armazenamento: o motorista usa o link ou "Já fiz check-in".
  }
}

export class PublicApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** Chamadas sem login. Não usa o `api` para não mandar o motorista ao login num erro. */
export async function dockPublic<T>(path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/public/dock${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new PublicApiError('Sem conexão. Verifique a internet e tente de novo.', 0)
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new PublicApiError(data.error || 'Não foi possível concluir. Tente de novo.', res.status)
  return data
}

/** Libera a largura mínima de desktop nas telas públicas. */
export function usePublicShell() {
  useEffect(() => {
    const root = document.documentElement
    root.classList.add('public-mobile')
    return () => root.classList.remove('public-mobile')
  }, [])
}

export function clockTime(value?: string | null): string {
  if (!value) return '—'
  return new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

export function elapsed(since: string | null, now: number): string {
  if (!since) return '—'
  const min = Math.max(0, Math.floor((now - new Date(since).getTime()) / 60_000))
  if (min < 60) return `${min} min`
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`
  return `${Math.floor(min / 1440)} d`
}

export const motosText = (n: number) => `${n} ${n === 1 ? 'moto' : 'motos'}`

export function expiryText(expiry: string | null, days?: number | null): string | null {
  if (!expiry) return null
  const date = `NF vence em ${expiry.split('-').reverse().join('/')}`
  if (days === 0) return `${date} (hoje)`
  if (days === 1) return `${date} (amanhã)`
  return days != null && days < 0 ? `NF venceu em ${expiry.split('-').reverse().join('/')}` : date
}

export function whatsappCallLink(entry: DockEntry): string {
  const text = `PAD SIF\n\nMotorista da minuta ${entry.minuta},\n\nFavor dirigir-se à doca ${entry.dock} para início do descarregamento.\n\nObrigado.`
  return `https://wa.me/55${entry.phone}?text=${encodeURIComponent(text)}`
}
