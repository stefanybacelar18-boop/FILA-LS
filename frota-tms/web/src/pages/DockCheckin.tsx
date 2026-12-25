import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PublicDriverShell } from '../components/PublicDriverShell'
import { Button, Input, Select, Textarea } from '../components/ui'
import { cn } from '../lib/cn'
import { positionIfRequired } from '../lib/driver-device'
import { dockPublic, savedDockToken, saveDockToken, type DriverDockView } from '../lib/dock'

const field = 'h-12 w-full text-base'
const plateProps = {
  placeholder: 'ABC1D23',
  maxLength: 8,
  autoCapitalize: 'characters',
  autoComplete: 'off',
  autoCorrect: 'off',
  spellCheck: false,
  required: true,
  className: `${field} uppercase`,
} as const

const empty = {
  minuta: '',
  driverName: '',
  phone: '',
  carrier: '',
  vehicleType: 'CONVENCIONAL',
  tractorPlate: '',
  trailerPlate: '',
  trailerPlate2: '',
  notes: '',
}

function Choice<T extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string
  value: T | null
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'min-h-12 rounded-[var(--radius)] border px-3 py-2 text-base font-medium',
              value === o.value
                ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-fg)]'
                : 'border-[var(--color-border-strong)] bg-[var(--color-surface)]',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/** Check-in do motorista pelo QR Code, sem login. */
export function DockCheckin() {
  const navigate = useNavigate()
  const [form, setForm] = useState(empty)
  const [where, setWhere] = useState<'patio' | 'viagem' | null>(null)
  const [racks, setRacks] = useState<'sim' | 'nao' | null>(null)
  const [recovering, setRecovering] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const saved = savedDockToken()

  const set = (key: keyof typeof empty) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  async function run(task: () => Promise<string>) {
    setError('')
    setLoading(true)
    try {
      const token = await task()
      saveDockToken(token)
      navigate(`/fila/${token}`)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  function onCheckin(e: FormEvent) {
    e.preventDefault()
    if (!where) return setError('Diga se você já está no pátio ou ainda em viagem.')
    if (!racks) return setError('Diga se vai voltar com racks vazios.')
    void run(async () => {
      const position = where === 'patio' ? await positionIfRequired() : undefined
      const entry = await dockPublic<DriverDockView>('/checkin', {
        ...form,
        position,
        returnsRacks: racks === 'sim',
        inYard: where === 'patio',
      })
      return entry.token
    })
  }

  function onRecover(e: FormEvent) {
    e.preventDefault()
    void run(async () => {
      const found = await dockPublic<{ token: string }>('/recuperar', {
        plate: form.tractorPlate,
        phone: form.phone,
      })
      return found.token
    })
  }

  const phoneInput = (
    <Input
      label="Telefone com DDD"
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      placeholder="(71) 90000-0000"
      value={form.phone}
      onChange={set('phone')}
      required
      className={field}
    />
  )
  const tractorInput = (
    <Input label="Placa do cavalo" {...plateProps} value={form.tractorPlate} onChange={set('tractorPlate')} />
  )
  const errorLine = error && (
    <p role="alert" className="text-sm font-medium text-[var(--color-danger)]">
      {error}
    </p>
  )

  function toggleRecover() {
    setRecovering((v) => !v)
    setError('')
  }

  if (recovering) {
    return (
      <PublicDriverShell title="Acompanhar meu check-in">
        <form onSubmit={onRecover} className="space-y-4">
          {tractorInput}
          {phoneInput}
          {errorLine}
          <Button type="submit" size="xl" className="w-full" loading={loading}>
            Ver minha posição
          </Button>
          <Button type="button" variant="ghost" size="xl" className="w-full" onClick={toggleRecover}>
            Fazer novo check-in
          </Button>
        </form>
      </PublicDriverShell>
    )
  }

  return (
    <PublicDriverShell title="Check-in para descarga">
      <div className="mb-6 flex flex-wrap gap-x-5 text-base font-medium text-[var(--color-primary)]">
        {saved && (
          <Link to={`/fila/${saved}`} className="inline-flex min-h-11 items-center underline">
            Abrir meu último check-in
          </Link>
        )}
        <button type="button" onClick={toggleRecover} className="min-h-11 underline">
          Já fiz check-in
        </button>
      </div>

      <form onSubmit={onCheckin} className="space-y-4">
        <Choice
          legend="Onde você está?"
          value={where}
          onChange={setWhere}
          options={[
            { value: 'patio', label: 'Já no pátio' },
            { value: 'viagem', label: 'Em viagem' },
          ]}
        />
        <Input label="Número da minuta" autoComplete="off" value={form.minuta} onChange={set('minuta')} required className={field} />
        <Input label="Seu nome completo" autoComplete="name" value={form.driverName} onChange={set('driverName')} required className={field} />
        {phoneInput}
        <Input label="Transportadora" autoComplete="organization" value={form.carrier} onChange={set('carrier')} required className={field} />
        <Select
          label="Tipo de veículo"
          value={form.vehicleType}
          onChange={set('vehicleType')}
          className={field}
          options={[
            { value: 'CONVENCIONAL', label: 'Convencional' },
            { value: 'BITREM', label: 'Bitrem' },
          ]}
        />
        {tractorInput}
        <Input label="Placa da carreta" {...plateProps} value={form.trailerPlate} onChange={set('trailerPlate')} />
        {form.vehicleType === 'BITREM' && (
          <Input label="Placa da segunda carreta" {...plateProps} value={form.trailerPlate2} onChange={set('trailerPlate2')} />
        )}
        <Choice
          legend="Vai voltar com racks vazios?"
          value={racks}
          onChange={setRacks}
          options={[
            { value: 'sim', label: 'Sim' },
            { value: 'nao', label: 'Não' },
          ]}
        />
        <Textarea label="Observação (opcional)" maxLength={500} value={form.notes} onChange={set('notes')} className="text-base" />
        {errorLine}
        <Button type="submit" size="xl" className="w-full" loading={loading}>
          Fazer check-in
        </Button>
        <p className="text-sm text-[var(--color-text-muted)]">
          Seus dados são usados só para organizar a fila de descarga.
        </p>
      </form>
    </PublicDriverShell>
  )
}
