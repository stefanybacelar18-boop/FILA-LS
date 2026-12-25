import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PublicDriverShell } from '../components/PublicDriverShell'
import { Button, Spinner } from '../components/ui'
import { cn } from '../lib/cn'
import { canNotify, enableNotifications, isIphoneBrowser, positionIfRequired, ringCall } from '../lib/driver-device'
import { clockTime, dockPublic, PublicApiError, type DriverDockView } from '../lib/dock'

function headline(e: DriverDockView): { big: string; text: string; strong?: boolean } {
  switch (e.status) {
    case 'EM_VIAGEM':
      return { big: 'Em viagem', text: 'Quando chegar ao pátio, toque no botão abaixo para entrar na fila.' }
    case 'AGUARDANDO':
      return e.position === 1
        ? { big: '1º', text: 'Você é o próximo. Fique perto do veículo.' }
        : { big: `${e.position ?? '—'}º`, text: `${(e.position ?? 1) - 1} na sua frente. Aguarde ser chamado.` }
    case 'CHAMADO':
      return { big: `Doca ${e.dock}`, text: 'É a sua vez. Vá para a doca agora.', strong: true }
    case 'EM_DESCARGA':
      return { big: `Doca ${e.dock}`, text: 'Descarga em andamento.' }
    case 'AUSENTE':
      return { big: 'Ausente', text: 'O operador marcou você como ausente. Procure-o para voltar à fila.' }
    case 'FINALIZADO':
      return { big: 'Finalizado', text: `Descarga concluída às ${clockTime(e.finishedAt)}. Boa viagem!` }
    case 'CANCELADO':
      return { big: 'Cancelado', text: 'Este check-in foi cancelado. Procure o operador.' }
  }
}

/** Liga o aviso com a tela apagada. Quem não puder usar continua vendo a posição aqui. */
function NotifyMe({ token }: { token: string }) {
  const [state, setState] = useState<'off' | 'saving' | 'on'>('off')
  const [error, setError] = useState('')
  if (!canNotify()) {
    return isIphoneBrowser() ? (
      <p className="mt-4 text-sm text-[var(--color-text-muted)]">
        No iPhone, para ser avisado com a tela apagada: toque em Compartilhar, depois em Adicionar à Tela de Início, e
        abra por lá.
      </p>
    ) : null
  }
  if (state === 'on') {
    return (
      <p role="status" className="mt-4 font-medium text-[var(--color-primary)]">
        Avisos ligados. Este celular avisa quando você for chamado.
      </p>
    )
  }
  async function enable() {
    setState('saving')
    setError('')
    try {
      await enableNotifications(token)
      setState('on')
    } catch (err) {
      setError((err as Error).message)
      setState('off')
    }
  }
  return (
    <div className="mt-4">
      <Button variant="secondary" size="xl" className="w-full" loading={state === 'saving'} onClick={() => void enable()}>
        Me avise quando for minha vez
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  )
}

/** Acompanhamento do motorista. Atualiza sozinho. */
export function DockTrack() {
  const { token = '' } = useParams()
  const qc = useQueryClient()
  const key = ['dock-entry', token]
  const [arriving, setArriving] = useState(false)
  const [arriveError, setArriveError] = useState('')

  const { data, error } = useQuery({
    queryKey: key,
    queryFn: () => dockPublic<DriverDockView>(`/entry/${encodeURIComponent(token)}`),
    refetchInterval: (q) =>
      ['FINALIZADO', 'CANCELADO'].includes(q.state.data?.status ?? '') ? false : 5_000,
    refetchOnWindowFocus: true,
    staleTime: 0,
  })

  const status = data?.status
  const previous = useRef(status)
  useEffect(() => {
    if (status === 'CHAMADO' && previous.current && previous.current !== 'CHAMADO') ringCall()
    previous.current = status
  }, [status])

  async function arrive() {
    setArriving(true)
    setArriveError('')
    try {
      qc.setQueryData(key, await dockPublic<DriverDockView>(`/entry/${encodeURIComponent(token)}/chegada`, { position: await positionIfRequired() }))
    } catch (err) {
      setArriveError((err as Error).message)
    } finally {
      setArriving(false)
    }
  }

  if (!data) {
    const missing = error instanceof PublicApiError && error.status === 404
    return (
      <PublicDriverShell title="Minha posição">
        {error ? (
          <div className="space-y-4">
            <p>{(error as Error).message}</p>
            {missing && (
              <Link to="/checkin" className="inline-flex min-h-11 items-center font-medium text-[var(--color-primary)] underline">
                Ir para o check-in
              </Link>
            )}
          </div>
        ) : (
          <Spinner size="lg" />
        )}
      </PublicDriverShell>
    )
  }

  const head = headline(data)
  const closed = data.status === 'FINALIZADO' || data.status === 'CANCELADO'
  return (
    <PublicDriverShell title={`Minuta ${data.minuta}`}>
      <section
        aria-live="assertive"
        className={cn(
          'rounded-[var(--radius)] border p-6 text-center',
          head.strong
            ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-fg)]'
            : 'border-[var(--color-border)] bg-[var(--color-surface)]',
        )}
      >
        <p className="font-display text-5xl font-bold tracking-tight break-words">{head.big}</p>
        <p className="mt-3 text-lg">{head.text}</p>
      </section>

      {data.status === 'EM_VIAGEM' && (
        <div className="mt-4">
          <Button size="xl" className="w-full" loading={arriving} onClick={() => void arrive()}>
            Cheguei no pátio
          </Button>
          {arriveError && <p role="alert" className="mt-2 text-sm text-[var(--color-danger)]">{arriveError}</p>}
        </div>
      )}

      {['EM_VIAGEM', 'AGUARDANDO', 'AUSENTE'].includes(data.status) && <NotifyMe key={token} token={token} />}

      <dl className="mt-6 divide-y divide-[var(--color-border)] text-base">
        {[
          ['Motorista', data.driverName],
          ['Transportadora', data.carrier],
          ['Placa do cavalo', data.tractorPlate],
          ['Placa da carreta', data.trailerPlate],
          ['Chegada no pátio', clockTime(data.arrivedAt)],
        ].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-3">
            <dt className="text-[var(--color-text-muted)]">{label}</dt>
            <dd className="min-w-0 text-right font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-4 text-sm text-[var(--color-text-muted)]">
        {error
          ? 'Sem conexão. A posição pode estar desatualizada.'
          : closed
            ? null
            : 'Esta tela atualiza sozinha. Deixe aberta.'}
      </p>
      {closed && (
        <Link to="/checkin" className="mt-2 inline-flex min-h-11 items-center font-medium text-[var(--color-primary)] underline">
          Fazer novo check-in
        </Link>
      )}
    </PublicDriverShell>
  )
}
