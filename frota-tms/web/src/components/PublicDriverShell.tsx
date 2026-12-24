import type { ReactNode } from 'react'
import { usePublicShell } from '../lib/dock'

/** Moldura das telas do motorista no celular (Fila e Docas). */
export function PublicDriverShell({ title, children }: { title: string; children: ReactNode }) {
  usePublicShell()
  return (
    <div className="min-h-dvh bg-[var(--color-bg)]">
      <div className="mx-auto w-full max-w-md px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
        <p className="font-display text-lg font-semibold tracking-tight">
          Frota<span className="text-[var(--color-primary)]">TMS</span>
        </p>
        <h1 className="mt-4 mb-6 font-display text-2xl font-semibold tracking-tight">{title}</h1>
        {children}
      </div>
    </div>
  )
}
