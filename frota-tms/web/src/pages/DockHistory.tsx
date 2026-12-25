import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileSpreadsheet } from 'lucide-react'
import { api, downloadReport } from '../lib/api'
import { clockTime, type DockEntry } from '../lib/dock'
import { formatDate } from '../lib/format'
import { Button, EmptyState, Input, PageHeader, Spinner } from '../components/ui'

interface HistoryData {
  rows: (DockEntry & { waitMinutes: number | null; unloadMinutes: number | null })[]
  summary: {
    total: number
    motos: number
    withoutCount: number
    averageWait: number | null
    averageUnload: number | null
  }
}

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bahia' })
const duration = (min: number | null) =>
  min === null ? '—' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`

/** Descargas concluídas: tempo de espera, tempo de descarga e planilha. */
export function DockHistory() {
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [downloading, setDownloading] = useState(false)
  const [failed, setFailed] = useState(false)
  const query = `from=${from}&to=${to}`
  const { data, isError } = useQuery({
    queryKey: ['dock', 'history', from, to],
    queryFn: async () => (await api.get<HistoryData>(`/dock/historico?${query}`)).data,
  })

  async function download() {
    setDownloading(true)
    setFailed(false)
    try {
      await downloadReport(`/dock/historico/excel?${query}`, `descargas-${from}-a-${to}.xlsx`)
    } catch {
      setFailed(true)
    } finally {
      setDownloading(false)
    }
  }

  const s = data?.summary
  const numbers = s && [
    ['Descargas', String(s.total), ''],
    ['Motos', String(s.motos), s.withoutCount ? `${s.withoutCount} sem quantidade importada` : ''],
    ['Espera média', duration(s.averageWait), 'da chegada ao início'],
    ['Descarga média', duration(s.averageUnload), 'do início ao fim'],
  ]

  return (
    <div>
      <PageHeader
        title="Histórico de descargas"
        actions={
          <Button variant="secondary" loading={downloading} disabled={!data?.rows.length} onClick={() => void download()}>
            <FileSpreadsheet className="h-4 w-4" />
            Baixar Excel
          </Button>
        }
      />
      <div className="mb-5 grid max-w-md grid-cols-2 gap-3">
        <Input label="De" type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        <Input label="Até" type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
      </div>
      {(isError || failed) && (
        <p role="alert" className="mb-4 text-sm text-[var(--color-danger)]">
          {failed ? 'Não foi possível baixar a planilha.' : 'Não foi possível carregar o histórico.'} Tente de novo.
        </p>
      )}
      {!data && !isError && <Spinner size="lg" />}
      {numbers && (
        <dl className="panel mb-5 grid grid-cols-2 overflow-hidden lg:grid-cols-4">
          {numbers.map(([label, value, detail]) => (
            <div key={label} className="p-4 shadow-[0_0_0_0.5px_var(--color-border)]">
              <dt className="text-sm text-[var(--color-text-muted)]">{label}</dt>
              <dd className="mt-1 font-display text-2xl font-semibold tabular-nums">{value}</dd>
              <dd className="text-sm text-[var(--color-text-muted)]">{detail}</dd>
            </div>
          ))}
        </dl>
      )}
      {data &&
        (data.rows.length === 0 ? (
          <EmptyState title="Nenhuma descarga no período" description="Escolha outras datas." />
        ) : (
          <div className="table-wrap panel">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Minuta</th>
                  <th>Data</th>
                  <th>Transportadora</th>
                  <th>Placas</th>
                  <th>Motos</th>
                  <th>Doca</th>
                  <th>Chegada</th>
                  <th>Fim</th>
                  <th>Espera</th>
                  <th>Descarga</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.minuta}</td>
                    <td>{formatDate(r.finishedAt)}</td>
                    <td>{r.carrier}</td>
                    <td>{[r.tractorPlate, r.trailerPlate, r.trailerPlate2].filter(Boolean).join(' / ')}</td>
                    <td>{r.motoCount ?? '—'}</td>
                    <td>{r.dock}</td>
                    <td>{clockTime(r.arrivedAt)}</td>
                    <td>{clockTime(r.finishedAt)}</td>
                    <td>{duration(r.waitMinutes)}</td>
                    <td>{duration(r.unloadMinutes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </div>
  )
}
