import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronRight, Copy } from 'lucide-react'
import { api } from '../lib/api'
import { cn } from '../lib/cn'
import { clockTime } from '../lib/dock'
import { useAuthStore } from '../stores/auth'
import { Button, Modal, PageHeader, Spinner } from '../components/ui'

type Level = 'urgente' | 'atencao' | 'conferir'

interface Insight {
  code: string
  level: Level
  title: string
  items: string[]
  href: string
}

interface TodayData {
  counts: {
    openTrips: number
    overdue: number
    returnsToday: number
    returnsTomorrow: number
    awaitingPlates: number
    available: number
    dockWaiting: number
    dockBusy: number
  }
  insights: Insight[]
  returnsToday: string[]
  returnsTomorrow: string[]
  dockVisible: boolean
  generatedAt: string
  text: string
}

const LEVELS: { level: Level; title: string; dot: string }[] = [
  { level: 'urgente', title: 'Resolver agora', dot: 'bg-[var(--color-danger)]' },
  { level: 'atencao', title: 'Ficar de olho', dot: 'bg-[var(--color-warning)]' },
  { level: 'conferir', title: 'Conferir cadastro', dot: 'bg-[var(--color-info)]' },
]

/** Telas de ação que o perfil Consulta não abre. */
const OPERATE_ONLY = ['/retornos', '/definir-placas']
const MAX_ITEMS = 6

function InsightRow({ insight, linked }: { insight: Insight; linked: boolean }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{insight.title}</span>
        <span className="mt-0.5 block text-sm break-words text-[var(--color-text-muted)]">
          {insight.items.slice(0, MAX_ITEMS).join(', ')}
          {insight.items.length > MAX_ITEMS && ` e mais ${insight.items.length - MAX_ITEMS}`}
        </span>
      </span>
      {linked && <ChevronRight className="h-5 w-5 shrink-0 text-[var(--color-text-muted)]" />}
    </>
  )
  const className = 'flex items-center gap-3 px-4 py-3'
  return linked ? (
    <Link to={insight.href} className={cn(className, 'hover:bg-[var(--color-surface-2)]')}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  )
}

/** Hoje: o que aconteceu, o que falta e o que não bate. Só lê os dados; nada é alterado aqui. */
export function Today() {
  const canOperate = useAuthStore((s) => s.hasRole('ADMIN', 'OPERACAO'))
  const [copied, setCopied] = useState(false)
  const [manualCopy, setManualCopy] = useState(false)
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['insights'],
    queryFn: async () => (await api.get<TodayData>('/insights')).data,
    refetchInterval: 60_000,
  })

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    )
  }
  if (!data) {
    return (
      <div className="py-16 text-center">
        <p className="mb-3">Não foi possível carregar o resumo.</p>
        <Button variant="secondary" onClick={() => void refetch()}>
          Tentar de novo
        </Button>
      </div>
    )
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(data!.text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setManualCopy(true)
    }
  }

  const canOpen = (href: string) => canOperate || !OPERATE_ONLY.includes(href)
  const c = data.counts
  const numbers = [
    { label: 'Viagens abertas', value: c.openTrips, detail: c.overdue ? `${c.overdue} em atraso` : 'nenhuma em atraso', alert: c.overdue > 0, href: '/viagens' },
    { label: 'Retornam hoje', value: c.returnsToday, detail: `${c.returnsTomorrow} amanhã`, href: '/retornos' },
    { label: 'Roteiros sem placa', value: c.awaitingPlates, detail: `${c.available} ${c.available === 1 ? 'placa livre' : 'placas livres'}`, href: '/definir-placas' },
    ...(data.dockVisible
      ? [{ label: 'Aguardando descarga', value: c.dockWaiting, detail: `${c.dockBusy} nas docas`, href: '/docas' }]
      : []),
  ]

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Hoje"
        description={`Atualizado às ${clockTime(data.generatedAt)}${isError ? '. Sem conexão, os dados podem estar antigos.' : ''}`}
        actions={
          <Button variant="secondary" onClick={() => void copy()}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Resumo copiado' : 'Copiar resumo para o grupo'}
          </Button>
        }
      />

      <div className={cn('panel mb-6 grid grid-cols-2 overflow-hidden', data.dockVisible ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
        {numbers.map((n) => {
          const body = (
            <>
              <p className="text-sm text-[var(--color-text-muted)]">{n.label}</p>
              <p className="mt-1 font-display text-3xl font-semibold tabular-nums">{n.value}</p>
              <p className={cn('mt-1 text-sm', n.alert ? 'font-medium text-[var(--color-danger)]' : 'text-[var(--color-text-muted)]')}>
                {n.detail}
              </p>
            </>
          )
          // Linhas entre as células em qualquer número de colunas.
          const className = 'block p-4 shadow-[0_0_0_0.5px_var(--color-border)]'
          return canOpen(n.href) ? (
            <Link key={n.label} to={n.href} className={cn(className, 'hover:bg-[var(--color-surface-2)]')}>
              {body}
            </Link>
          ) : (
            <div key={n.label} className={className}>
              {body}
            </div>
          )
        })}
      </div>

      {data.insights.length === 0 && (
        <p className="panel px-4 py-6 text-center">Nada pendente: sem atrasos, prazos vencendo ou cadastros divergentes.</p>
      )}
      <div className="space-y-6">
        {LEVELS.map(({ level, title, dot }) => {
          const rows = data.insights.filter((i) => i.level === level)
          if (rows.length === 0) return null
          return (
            <section key={level}>
              <h2 className="mb-2 flex items-center gap-2 font-semibold">
                <span aria-hidden className={cn('h-2.5 w-2.5 rounded-full', dot)} />
                {title}
              </h2>
              <div className="panel divide-y divide-[var(--color-border)] overflow-hidden">
                {rows.map((i) => (
                  <InsightRow key={i.code} insight={i} linked={canOpen(i.href)} />
                ))}
              </div>
            </section>
          )
        })}

        {(data.returnsToday.length > 0 || data.returnsTomorrow.length > 0) && (
          <section>
            <h2 className="mb-2 font-semibold">Placas que retornam</h2>
            <dl className="panel divide-y divide-[var(--color-border)]">
              {[
                ['Hoje', data.returnsToday],
                ['Amanhã', data.returnsTomorrow],
              ].map(([label, plates]) => (
                <div key={label as string} className="flex gap-4 px-4 py-3">
                  <dt className="w-16 shrink-0 text-[var(--color-text-muted)]">{label}</dt>
                  <dd className="font-medium">{(plates as string[]).join(', ') || 'Nenhuma'}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>

      <Modal open={manualCopy} onClose={() => setManualCopy(false)} title="Resumo para o grupo" size="sm">
        <p className="mb-3">Este navegador não deixou copiar sozinho. Selecione o texto e copie:</p>
        <textarea
          readOnly
          value={data.text}
          rows={12}
          onFocus={(e) => e.target.select()}
          className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
        />
      </Modal>
    </div>
  )
}
