import { useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MapPin, Upload } from 'lucide-react'
import { api } from '../lib/api'
import { motosText } from '../lib/dock'
import { currentPosition } from '../lib/driver-device'
import { Button, Input, PageHeader } from '../components/ui'

interface ImportResult {
  total: number
  created: number
  updated: number
  withoutExpiry: number
  inQueue: number
  skipped: number
}
interface MinutaList {
  total: number
  rows: { minuta: string; motoCount: number; earliestExpiry: string | null }[]
}
type Fence = { lat: number; lng: number; radius: number }

const message = (err: unknown) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
  'Não foi possível concluir. Tente de novo.'

function Minutas() {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const { data } = useQuery({
    queryKey: ['dock', 'minutas', q],
    queryFn: async () => (await api.get<MinutaList>('/dock/minutas', { params: { q } })).data,
  })
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const body = new FormData()
      body.append('file', file)
      return (await api.post<ImportResult>('/dock/minutas/importar', body, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })).data
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['dock'] }),
  })
  const r = upload.data

  return (
    <section className="panel p-4 sm:p-5">
      <h2 className="font-semibold">Minutas</h2>
      <p className="mt-1 mb-4 text-sm text-[var(--color-text-muted)]">
        Importe a ConsultaGeralMotos, ou uma planilha com minuta, quantidade e vencimento. A nota que vence antes
        passa na frente, e a que vence amanhã vira prioridade.
      </p>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="sr-only"
        aria-label="Planilha de minutas"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) upload.mutate(file)
          e.target.value = ''
        }}
      />
      <Button loading={upload.isPending} onClick={() => input.current?.click()}>
        <Upload className="h-4 w-4" />
        Importar planilha
      </Button>
      {upload.error && (
        <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">
          {message(upload.error)}
        </p>
      )}
      {r && !upload.isPending && (
        <div role="status" className="mt-3 text-sm">
          <p className="font-medium">
            {r.total} minutas lidas: {r.created} novas e {r.updated} atualizadas.
          </p>
          <p className="text-[var(--color-text-muted)]">
            {r.inQueue} estão na fila agora. {r.withoutExpiry} sem vencimento.
            {r.skipped > 0 && ` ${r.skipped} linhas sem número de minuta foram ignoradas.`}
          </p>
        </div>
      )}
      <div className="mt-5">
        <Input label="Consultar minuta" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="mt-3 max-h-80 divide-y divide-[var(--color-border)] overflow-y-auto">
          {data?.rows.map((m) => (
            <li key={m.minuta} className="flex flex-wrap justify-between gap-x-4 py-2 text-sm">
              <span className="font-medium">{m.minuta}</span>
              <span>
                {motosText(m.motoCount)},{' '}
                {m.earliestExpiry ? `vencimento ${m.earliestExpiry.split('-').reverse().join('/')}` : 'sem vencimento'}
              </span>
            </li>
          ))}
        </ul>
        {data?.rows.length === 0 && (
          <p className="py-3 text-sm text-[var(--color-text-muted)]">
            {q ? 'Nenhuma minuta com esse número.' : 'Nenhuma minuta importada.'}
          </p>
        )}
        {data && data.total > data.rows.length && !q && (
          <p className="pt-2 text-sm text-[var(--color-text-muted)]">
            Mostrando {data.rows.length} de {data.total}. Use a busca para achar outra.
          </p>
        )}
      </div>
    </section>
  )
}

function FenceForm({ saved }: { saved: Fence | null }) {
  const qc = useQueryClient()
  const [place, setPlace] = useState<{ lat: number; lng: number; accuracy?: number } | null>(saved)
  const [radius, setRadius] = useState(String(saved?.radius ?? 300))
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState('')
  const save = useMutation({
    mutationFn: (geofence: Fence | null) => api.put('/dock/cerca', { geofence }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['dock', 'cerca'] }),
    onError: (err) => setError(message(err)),
  })

  async function locate() {
    setLocating(true)
    setError('')
    try {
      setPlace(await currentPosition())
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLocating(false)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!place) return setError('Marque primeiro a localização do pátio.')
    save.mutate({ lat: place.lat, lng: place.lng, radius: Number(radius) })
  }

  return (
    <section className="panel p-4 sm:p-5">
      <h2 className="font-semibold">Confirmação de chegada por GPS</h2>
      <p className="mt-1 mb-4 text-sm text-[var(--color-text-muted)]">
        {saved
          ? `Ligada: o motorista só confirma a chegada a até ${saved.radius} m do pátio. O operador continua podendo marcar a chegada.`
          : 'Desligada: o motorista confirma a chegada de qualquer lugar. Para ligar, abra esta tela no celular, no pátio.'}
      </p>
      <form onSubmit={submit} className="space-y-4">
        <Button type="button" variant="secondary" loading={locating} onClick={() => void locate()}>
          <MapPin className="h-4 w-4" />
          Usar minha localização atual
        </Button>
        {place && (
          <p className="text-sm">
            <a
              className="font-medium text-[var(--color-primary)] underline"
              target="_blank"
              rel="noreferrer"
              href={`https://www.google.com/maps?q=${place.lat},${place.lng}`}
            >
              Conferir no mapa
            </a>
            {place.accuracy !== undefined && ` (precisão de ${Math.round(place.accuracy)} m)`}
          </p>
        )}
        <Input
          label="Raio em metros"
          type="number"
          inputMode="numeric"
          min={50}
          max={5000}
          required
          value={radius}
          onChange={(e) => setRadius(e.target.value)}
        />
        {error && (
          <p role="alert" className="text-sm text-[var(--color-danger)]">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={save.isPending}>
            {saved ? 'Salvar' : 'Ligar GPS'}
          </Button>
          {saved && (
            <Button type="button" variant="ghost" disabled={save.isPending} onClick={() => save.mutate(null)}>
              Desligar
            </Button>
          )}
        </div>
      </form>
    </section>
  )
}

/** Minutas importadas e cerca do pátio. Só Admin. */
export function DockSettings() {
  const { data: fence } = useQuery({
    queryKey: ['dock', 'cerca'],
    queryFn: async () => (await api.get<Fence | null>('/dock/cerca')).data,
  })
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Minutas e pátio" />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Minutas />
        {fence !== undefined && <FenceForm key={JSON.stringify(fence)} saved={fence} />}
      </div>
    </div>
  )
}
