import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { History, MessageCircle, QrCode, Settings2, Star, Tv } from 'lucide-react'
import { Link } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { api } from '../lib/api'
import { cn } from '../lib/cn'
import {
  clockTime,
  elapsed,
  expiryText,
  motosText,
  whatsappCallLink,
  type DockAction,
  type DockBoardData,
  type DockEntry,
} from '../lib/dock'
import { useAuthStore } from '../stores/auth'
import { Badge, Button, ConfirmModal, EmptyState, Input, Modal, PageHeader, Spinner } from '../components/ui'

function errorText(err: unknown): string {
  return (
    (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
    'Não foi possível concluir. Tente de novo.'
  )
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section className="panel">
      <h2 className="flex items-baseline justify-between border-b border-[var(--color-border)] px-4 py-3 font-semibold">
        {title}
        <span className="text-sm font-medium text-[var(--color-text-muted)] tabular-nums">{count}</span>
      </h2>
      {children}
    </section>
  )
}

function Vehicle({ entry }: { entry: DockEntry }) {
  const plates = [entry.tractorPlate, entry.trailerPlate, entry.trailerPlate2].filter(Boolean).join(' / ')
  const expiry = expiryText(entry.earliestExpiry, entry.expiryDays)
  const urgent = entry.expiryDays !== null && entry.expiryDays <= 1
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-semibold break-words">Minuta {entry.minuta}</span>
        {entry.priority && <Badge tone="warning">{entry.autoPriority ? 'Prioridade: vence amanhã' : 'Prioridade'}</Badge>}
        {entry.vehicleType === 'BITREM' && <Badge>Bitrem</Badge>}
        {entry.returnsRacks && <Badge tone="info">Volta com racks</Badge>}
      </p>
      <p className="mt-0.5 text-sm">{plates}</p>
      {(entry.motoCount || expiry) && (
        <p className={cn('text-sm font-medium', urgent && 'text-[var(--color-danger)]')}>
          {[entry.motoCount && motosText(entry.motoCount), expiry].filter(Boolean).join(', ')}
        </p>
      )}
      <p className="text-sm break-words text-[var(--color-text-muted)]">
        {entry.driverName}, {entry.carrier}
      </p>
      {entry.notes && <p className="mt-1 text-sm break-words">Obs.: {entry.notes}</p>}
    </div>
  )
}

/** Fila e Docas: painel do operador. */
export function DockBoard() {
  const qc = useQueryClient()
  const isAdmin = useAuthStore((s) => s.hasRole('ADMIN'))
  const canSeeHistory = useAuthStore((s) => s.hasRole('ADMIN', 'OPERACAO'))
  const [now, setNow] = useState(() => Date.now())
  const [calling, setCalling] = useState<DockEntry | null>(null)
  const [dock, setDock] = useState('')
  const [canceling, setCanceling] = useState<DockEntry | null>(null)
  const [qrOpen, setQrOpen] = useState(false)

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])

  const { data, isLoading, isError } = useQuery({
    queryKey: ['dock'],
    queryFn: async () => (await api.get<DockBoardData>('/dock')).data,
    // O aviso em tempo real atualiza na hora; isto cobre queda de conexão.
    refetchInterval: 20_000,
    staleTime: 0,
  })

  const refresh = () => qc.invalidateQueries({ queryKey: ['dock'] })
  const act = useMutation({
    mutationFn: ({ id, ...body }: { id: string; action: DockAction; dock?: string }) =>
      api.post(`/dock/${id}/action`, body),
    onSuccess: () => {
      setCalling(null)
      setCanceling(null)
    },
    onSettled: refresh,
  })
  const prioritize = useMutation({
    mutationFn: (e: DockEntry) => api.post(`/dock/${e.id}/priority`, { priority: !e.priority }),
    onSettled: refresh,
  })
  const busy = act.isPending || prioritize.isPending
  const failure = act.error ?? prioritize.error

  const run = (entry: DockEntry, action: DockAction) => act.mutate({ id: entry.id, action })

  function openCall(entry: DockEntry) {
    act.reset()
    setDock(entry.dock ?? '')
    setCalling(entry)
  }

  function openCancel(entry: DockEntry) {
    act.reset()
    setCanceling(entry)
  }

  function onCall(e: FormEvent) {
    e.preventDefault()
    if (calling) act.mutate({ id: calling.id, action: 'chamar', dock })
  }

  const secondary = (entry: DockEntry, action: DockAction, label: string) => (
    <Button variant="secondary" size="sm" disabled={busy} onClick={() => run(entry, action)}>
      {label}
    </Button>
  )
  const cancel = (entry: DockEntry) => (
    <Button variant="ghost" size="sm" disabled={busy} onClick={() => openCancel(entry)}>
      Cancelar
    </Button>
  )

  const checkinUrl = `${window.location.origin}/checkin`
  const linkButton =
    'inline-flex h-9 items-center gap-2 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 text-sm font-medium hover:bg-[var(--color-surface-2)]'
  const row = 'flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4 border-b border-[var(--color-border)] px-4 py-3 last:border-0'
  const actions = 'flex shrink-0 flex-wrap gap-2 sm:justify-end'

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    )
  }
  if (!data) return <EmptyState title="Não foi possível carregar a fila" description="Verifique a conexão." />

  return (
    <div className="page-desktop">
      <PageHeader
        title="Fila e Docas"
        actions={
          <>
            <Button variant="secondary" onClick={() => setQrOpen(true)}>
              <QrCode className="h-4 w-4" />
              QR do check-in
            </Button>
            <Button variant="secondary" onClick={() => window.open('/tv', '_blank', 'noopener')}>
              <Tv className="h-4 w-4" />
              Abrir TV
            </Button>
            {canSeeHistory && (
              <Link to="/docas/historico" className={linkButton}>
                <History className="h-4 w-4" />
                Histórico
              </Link>
            )}
            {isAdmin && (
              <Link to="/docas/ajustes" className={linkButton}>
                <Settings2 className="h-4 w-4" />
                Minutas e pátio
              </Link>
            )}
          </>
        }
      />

      {(isError || (failure && !calling && !canceling)) && (
        <p role="alert" className="mb-4 rounded-[var(--radius)] border border-[var(--color-danger)] px-4 py-3 text-sm text-[var(--color-danger)]">
          {failure ? errorText(failure) : 'Sem conexão. A lista pode estar desatualizada.'}
        </p>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[1.25fr_1fr]">
        <Section title="Aguardando descarga" count={data.waiting.length}>
          {data.waiting.length === 0 ? (
            <EmptyState title="Ninguém na fila" description="Quem chegar ao pátio aparece aqui." />
          ) : (
            data.waiting.map((e, i) => (
              <div key={e.id} className={row}>
                <div className="flex min-w-0 gap-4">
                  <span className="w-8 shrink-0 font-display text-xl font-semibold tabular-nums">{i + 1}º</span>
                  <div className="min-w-0">
                    <Vehicle entry={e} />
                    <p className="mt-1 text-sm text-[var(--color-text-muted)]">
                      Chegou às {clockTime(e.arrivedAt)}, espera há {elapsed(e.arrivedAt, now)}
                    </p>
                  </div>
                </div>
                <div className={actions}>
                  <Button size="sm" disabled={busy} onClick={() => openCall(e)}>
                    Chamar
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    aria-pressed={e.priority}
                    aria-label={e.priority ? 'Tirar prioridade' : 'Dar prioridade'}
                    title={e.priority ? 'Tirar prioridade' : 'Dar prioridade'}
                    onClick={() => prioritize.mutate(e)}
                  >
                    <Star className={cn('h-4 w-4', e.priority && 'fill-current text-[var(--color-warning)]')} />
                  </Button>
                  {secondary(e, 'ausente', 'Ausente')}
                  {cancel(e)}
                </div>
              </div>
            ))
          )}
        </Section>

        <div className="space-y-5">
          <Section title="Nas docas" count={data.called.length + data.unloading.length}>
            {data.called.length + data.unloading.length === 0 && (
              <EmptyState title="Docas livres" description="Chame o próximo da fila." />
            )}
            {data.called.map((e) => (
              <div key={e.id} className="border-b border-[var(--color-border)] px-4 py-3 last:border-0">
                <p className="mb-1 flex items-center justify-between font-display text-lg font-semibold">
                  Doca {e.dock}
                  <Badge tone="warning">Chamado há {elapsed(e.calledAt, now)}</Badge>
                </p>
                <Vehicle entry={e} />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" disabled={busy} onClick={() => run(e, 'iniciar')}>
                    Iniciar descarga
                  </Button>
                  <a
                    href={whatsappCallLink(e)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius)] border border-[var(--color-border)] px-3 text-xs font-medium hover:bg-[var(--color-surface-2)]"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Avisar no WhatsApp
                  </a>
                  <Button variant="secondary" size="sm" disabled={busy} onClick={() => openCall(e)}>
                    Trocar doca
                  </Button>
                  {secondary(e, 'ausente', 'Ausente')}
                  {secondary(e, 'voltar', 'Voltar à fila')}
                </div>
              </div>
            ))}
            {data.unloading.map((e) => (
              <div key={e.id} className="border-b border-[var(--color-border)] px-4 py-3 last:border-0">
                <p className="mb-1 flex items-center justify-between font-display text-lg font-semibold">
                  Doca {e.dock}
                  <Badge tone="primary">Descarregando há {elapsed(e.unloadStartedAt, now)}</Badge>
                </p>
                <Vehicle entry={e} />
                <Button size="sm" className="mt-3" disabled={busy} onClick={() => run(e, 'finalizar')}>
                  Finalizar descarga
                </Button>
              </div>
            ))}
          </Section>

          {data.absent.length > 0 && (
            <Section title="Ausentes" count={data.absent.length}>
              {data.absent.map((e) => (
                <div key={e.id} className={row}>
                  <Vehicle entry={e} />
                  <div className={actions}>
                    {secondary(e, 'voltar', 'Voltar à fila')}
                    {cancel(e)}
                  </div>
                </div>
              ))}
            </Section>
          )}

          <Section title="Em viagem" count={data.traveling.length}>
            {data.traveling.length === 0 ? (
              <p className="px-4 py-4 text-sm text-[var(--color-text-muted)]">Nenhum veículo a caminho.</p>
            ) : (
              data.traveling.map((e) => (
                <div key={e.id} className={row}>
                  <Vehicle entry={e} />
                  <div className={actions}>
                    {secondary(e, 'chegou', 'Chegou')}
                    {cancel(e)}
                  </div>
                </div>
              ))
            )}
          </Section>

          <Section title="Finalizados hoje" count={data.finishedToday.length}>
            {data.finishedToday.length === 0 ? (
              <p className="px-4 py-4 text-sm text-[var(--color-text-muted)]">Nenhuma descarga concluída hoje.</p>
            ) : (
              data.finishedToday.map((e) => (
                <div key={e.id} className={row}>
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold break-words">Minuta {e.minuta}</p>
                    <p className="text-[var(--color-text-muted)]">
                      Doca {e.dock}, concluída às {clockTime(e.finishedAt)}
                    </p>
                  </div>
                  {secondary(e, 'reabrir', 'Desfazer')}
                </div>
              ))
            )}
          </Section>
        </div>
      </div>

      <Modal open={Boolean(calling)} onClose={() => setCalling(null)} title={`Chamar minuta ${calling?.minuta ?? ''}`} size="sm">
        <form onSubmit={onCall} className="space-y-4">
          <Input label="Doca" value={dock} onChange={(e) => setDock(e.target.value)} maxLength={20} autoFocus required className="h-12 text-lg" />
          {act.error && (
            <p role="alert" className="text-sm text-[var(--color-danger)]">
              {errorText(act.error)}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCalling(null)}>
              Fechar
            </Button>
            <Button type="submit" loading={act.isPending}>
              Chamar para a doca
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(canceling)}
        onClose={() => setCanceling(null)}
        onConfirm={() => canceling && run(canceling, 'cancelar')}
        title={`Cancelar minuta ${canceling?.minuta ?? ''}?`}
        message="O veículo sai da fila e o motorista vê o check-in como cancelado. Para voltar, ele faz um novo check-in."
        confirmLabel="Tirar da fila"
        danger
        loading={act.isPending}
        error={act.error ? errorText(act.error) : null}
      />

      <Modal open={qrOpen} onClose={() => setQrOpen(false)} title="QR do check-in" size="sm">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="rounded-[var(--radius)] bg-white p-4">
            <QRCodeSVG value={checkinUrl} size={240} />
          </div>
          <p>O motorista aponta a câmera e faz o check-in, sem senha.</p>
          <p className="font-medium break-all">{checkinUrl}</p>
        </div>
      </Modal>
    </div>
  )
}
