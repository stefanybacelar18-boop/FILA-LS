import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { dockPublic, usePublicShell, type DockTvData } from '../lib/dock'

/** Painel da TV do pátio. Sem nome, telefone nem placa completa: qualquer um pode ver. */
export function DockTv() {
  usePublicShell()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  const { data, isError } = useQuery({
    queryKey: ['dock-tv'],
    queryFn: () => dockPublic<DockTvData>('/tv'),
    refetchInterval: 4_000,
    refetchIntervalInBackground: true,
    staleTime: 0,
  })

  const called = data?.called ?? []
  const unloading = data?.unloading ?? []
  const next = data?.next ?? []

  return (
    <div className="flex min-h-dvh flex-col bg-[#0c0c0c] text-[clamp(1rem,1.5vw,2rem)] text-white">
      <header className="flex items-center justify-between border-b border-white/15 px-[3vw] py-[1.5vw]">
        <p className="font-display text-[1.3em] font-semibold">Fila e Docas</p>
        <p className="font-display text-[1.8em] font-semibold tabular-nums">
          {now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
        </p>
      </header>

      <div className="grid flex-1 lg:grid-cols-[1.7fr_1fr]">
        <section className="p-[3vw]" aria-live="polite">
          <h1 className="text-[1.3em] font-semibold text-teal-300">Dirija-se à doca</h1>
          {called.length === 0 ? (
            <p className="mt-[1.5vw] text-[1.6em] text-white/70">Nenhuma minuta chamada agora</p>
          ) : (
            <ul className="mt-[1.5vw] space-y-[1vw]">
              {called.slice(0, 4).map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-[2vw] rounded-lg bg-teal-300 px-[2vw] py-[1.2vw] text-[#042f2e]">
                  <div className="min-w-0">
                    <p className="font-display text-[2.4em] leading-tight font-bold break-words">{e.minuta}</p>
                    <p className="truncate">
                      Placa {e.plate}, {e.carrier}
                    </p>
                  </div>
                  <p className="shrink-0 font-display text-[2.8em] leading-none font-bold">Doca {e.dock}</p>
                </li>
              ))}
            </ul>
          )}
          {unloading.length > 0 && (
            <div className="mt-[3vw]">
              <h2 className="font-semibold text-white/70">Em descarga</h2>
              <ul className="mt-[0.8vw] flex flex-wrap gap-x-[3vw] gap-y-[0.8vw]">
                {unloading.map((e) => (
                  <li key={e.id}>
                    Doca {e.dock}: <span className="font-semibold">{e.minuta}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="border-t border-white/15 p-[3vw] lg:border-t-0 lg:border-l">
          <h2 className="text-[1.3em] font-semibold">Próximas minutas</h2>
          {next.length === 0 ? (
            <p className="mt-[1.5vw] text-white/70">Fila vazia</p>
          ) : (
            <ol className="mt-[1vw] divide-y divide-white/15">
              {next.map((e, i) => (
                <li key={e.id} className="flex items-baseline gap-[1.5vw] py-[1vw]">
                  <span className="w-[1.6em] shrink-0 text-white/70 tabular-nums">{i + 1}º</span>
                  <div className="min-w-0">
                    <p className="font-display text-[1.6em] leading-tight font-semibold break-words">{e.minuta}</p>
                    <p className="text-[0.85em] text-white/70">
                      Placa {e.plate}
                      {e.priority ? ', prioridade' : ''}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
          {data && data.waitingCount > next.length && (
            <p className="mt-[1vw] text-white/70">Mais {data.waitingCount - next.length} aguardando</p>
          )}
        </section>
      </div>
      {isError && (
        <p className="bg-amber-300 px-[3vw] py-2 font-semibold text-black">Sem conexão. Tentando de novo…</p>
      )}
    </div>
  )
}
