import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  Truck,
  Building2,
  Route,
  Tags,
  RotateCcw,
  History,
  Users,
  UserRound,
  Moon,
  Sun,
  LogOut,
  ChevronDown,
  Search,
  KeyRound,
  Wrench,
  ClipboardList,
  LayoutDashboard,
  FileSearch,
  Warehouse,
  CalendarCheck,
  FileBarChart,
  Menu,
  X,
} from 'lucide-react'
import { cn } from '../../lib/cn'
import { useAuthStore } from '../../stores/auth'
import { useThemeStore } from '../../stores/theme'
import { roleLabels } from '../../lib/labels'
import type { Role } from '../../types'
import { api } from '../../lib/api'
import { useTableCards } from '../../lib/table-cards'
import { Button, Input, Modal, Spinner } from '../ui'

interface NavItem {
  to: string
  label: string
  icon: typeof Route
}

const navByRole: Record<Role, { primary: NavItem[]; secondary: NavItem[] }> = {
  ADMIN: {
    primary: [
      { to: '/hoje', label: 'Hoje', icon: CalendarCheck },
      { to: '/roteiros', label: 'Roteiros', icon: Route },
      { to: '/definir-placas', label: 'Definir placa', icon: Tags },
      { to: '/retornos', label: 'Retornos', icon: RotateCcw },
      { to: '/docas', label: 'Fila e Docas', icon: Warehouse },
      { to: '/chassi', label: 'Chassi / NF', icon: FileSearch },
      { to: '/justificativas', label: 'Justificativas', icon: ClipboardList },
      { to: '/pernoites', label: 'Pernoites LSL', icon: Moon },
      { to: '/manutencao', label: 'Manutenção', icon: Wrench },
    ],
    secondary: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/historico', label: 'Histórico', icon: History },
      { to: '/relatorios', label: 'Relatórios', icon: FileBarChart },
      { to: '/frota', label: 'Frota', icon: Truck },
      { to: '/motoristas', label: 'Motoristas', icon: UserRound },
      { to: '/concessionarias', label: 'Concessionárias', icon: Building2 },
      { to: '/usuarios', label: 'Usuários', icon: Users },
    ],
  },
  OPERACAO: {
    primary: [
      { to: '/definir-placas', label: 'Definir placa', icon: Tags },
      { to: '/retornos', label: 'Retornos', icon: RotateCcw },
      { to: '/docas', label: 'Fila e Docas', icon: Warehouse },
      { to: '/chassi', label: 'Chassi / NF', icon: FileSearch },
      { to: '/hoje', label: 'Hoje', icon: CalendarCheck },
      { to: '/roteiros', label: 'Roteiros', icon: Route },
    ],
    secondary: [
      { to: '/frota', label: 'Frota', icon: Truck },
      { to: '/manutencao', label: 'Manutenção', icon: Wrench },
      { to: '/motoristas', label: 'Motoristas', icon: UserRound },
    ],
  },
  CONSULTA: {
    primary: [
      { to: '/hoje', label: 'Hoje', icon: CalendarCheck },
      { to: '/roteiros', label: 'Roteiros', icon: Route },
      { to: '/chassi', label: 'Chassi / NF', icon: FileSearch },
      { to: '/frota', label: 'Frota', icon: Truck },
    ],
    secondary: [{ to: '/historico', label: 'Histórico', icon: History }, { to: '/pernoites', label: 'Pernoites LSL', icon: Moon }],
  },
  EMPILHADOR: {
    primary: [{ to: '/docas', label: 'Fila e Docas', icon: Warehouse }],
    secondary: [],
  },
}

/** Barra de baixo no celular: o que cada perfil mais usa. O resto fica em "Menu". */
const mobileTabs: Record<Role, string[]> = {
  ADMIN: ['/hoje', '/roteiros', '/retornos', '/docas'],
  OPERACAO: ['/definir-placas', '/retornos', '/docas', '/hoje'],
  CONSULTA: ['/hoje', '/roteiros', '/chassi', '/frota'],
  EMPILHADOR: ['/docas'],
}

function NavGroup({ items, onNavigate }: { items: NavItem[]; onNavigate: () => void }) {
  return (
    <div className="space-y-0.5">
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-base lg:min-h-0 lg:text-[0.9375rem] font-medium transition-colors',
              isActive
                ? 'bg-white/10 text-white'
                : 'text-[var(--color-text-sidebar)] hover:bg-white/5 hover:text-white',
            )
          }
        >
          <item.icon className="h-4 w-4 shrink-0 opacity-70" />
          {item.label}
        </NavLink>
      ))}
    </div>
  )
}

export function AppLayout() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const theme = useThemeStore((s) => s.theme)
  const toggleTheme = useThemeStore((s) => s.toggle)
  const applyTheme = useThemeStore((s) => s.apply)
  const [userMenu, setUserMenu] = useState(false)
  const [q, setQ] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  useTableCards(mainRef)

  useEffect(() => {
    mainRef.current?.scrollTo(0, 0)
  }, [pathname])

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])
  const [pwdOpen, setPwdOpen] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [pwdError, setPwdError] = useState('')
  const [pwdOk, setPwdOk] = useState('')
  const [pwdLoading, setPwdLoading] = useState(false)

  useEffect(() => {
    applyTheme()
  }, [applyTheme])

  const groups = useMemo(() => {
    if (!user?.role) return { primary: [], secondary: [] }
    return navByRole[user.role]
  }, [user?.role])

  const tabs = useMemo(() => {
    const all = [...groups.primary, ...groups.secondary]
    return (user ? mobileTabs[user.role] : []).flatMap((to) => all.find((item) => item.to === to) ?? [])
  }, [groups, user])

  function onSearch(e: FormEvent) {
    e.preventDefault()
    const query = q.trim()
    if (query.length < 2) return
    navigate(`/busca?q=${encodeURIComponent(query)}`)
  }

  function handleLogout() {
    queryClient.clear()
    logout()
    navigate('/login')
  }

  async function onChangePassword(e: FormEvent) {
    e.preventDefault()
    setPwdError('')
    setPwdOk('')
    setPwdLoading(true)
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword })
      setPwdOk('Senha alterada com sucesso.')
      setCurrentPassword('')
      setNewPassword('')
    } catch (err: unknown) {
      setPwdError(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
          'Não foi possível alterar a senha.',
      )
    } finally {
      setPwdLoading(false)
    }
  }

  return (
    <div className="flex h-dvh overflow-hidden">
      {menuOpen && (
        <button
          type="button"
          aria-label="Fechar menu"
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 h-full w-72 max-w-[85vw] shrink-0 flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] lg:static lg:flex lg:w-60',
          menuOpen ? 'flex' : 'hidden',
          'bg-[var(--color-bg-sidebar)] text-[var(--color-text-sidebar)]',
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between px-5">
          <Link to="/" onClick={() => setMenuOpen(false)} className="font-display text-lg font-semibold tracking-tight text-white">
            Frota<span className="text-teal-400">TMS</span>
          </Link>
          <button
            type="button"
            aria-label="Fechar menu"
            className="-mr-2 p-3 lg:hidden"
            onClick={() => setMenuOpen(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="scrollbar-thin flex-1 space-y-5 overflow-y-auto px-3 pb-4">
          <NavGroup items={groups.primary} onNavigate={() => setMenuOpen(false)} />
          {groups.secondary.length > 0 && (
            <div>
              <p className="mb-1.5 px-3 text-[0.65rem] font-semibold tracking-wider text-white/30 uppercase">
                Mais
              </p>
              <NavGroup items={groups.secondary} onNavigate={() => setMenuOpen(false)} />
            </div>
          )}
        </nav>

        <div className="px-5 py-3 text-[0.7rem] text-white/35">
          {user ? roleLabels[user.role] : ''}
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="z-20 flex h-14 shrink-0 items-center gap-3 border-b border-[var(--color-border)] bg-[var(--color-bg-elevated)] px-4 lg:px-6">
          {user?.role !== 'EMPILHADOR' && (
            <form onSubmit={onSearch} role="search" className="relative w-80 min-w-0 flex-1 sm:flex-none">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar…"
              aria-label="Buscar placa, motorista, roteiro, chassi ou nota"
              type="search"
              enterKeyHint="search"
              className="h-9 w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] pr-3 pl-9 text-sm outline-none focus:border-[var(--color-primary)]"
            />
          </form>
          )}

          <div className="ml-auto flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={toggleTheme}
              className="hidden rounded-md p-2 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-2)] sm:block"
              aria-label="Alternar tema"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setUserMenu((v) => !v)}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-[var(--color-surface-2)]"
              >
                <span className="max-w-24 truncate font-medium sm:max-w-none">{user?.name}</span>
                <ChevronDown className="h-4 w-4 text-[var(--color-text-muted)]" />
              </button>
              {userMenu && (
                <>
                  <button
                    type="button"
                    className="fixed inset-0 z-10"
                    aria-label="Fechar menu"
                    onClick={() => setUserMenu(false)}
                  />
                  <div className="absolute right-0 z-20 mt-1 w-48 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] py-1 shadow-[var(--shadow-md)]">
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenu(false)
                        setPwdOpen(true)
                        setPwdError('')
                        setPwdOk('')
                      }}
                      className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-[var(--color-surface-2)]"
                    >
                      <KeyRound className="h-4 w-4" />
                      Trocar senha
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2 px-3 py-2 text-sm text-[var(--color-danger)] hover:bg-[var(--color-surface-2)]"
                    >
                      <LogOut className="h-4 w-4" />
                      Sair
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main ref={mainRef} className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-6 xl:p-8">
          <Suspense
            fallback={
              <div className="flex justify-center py-16">
                <Spinner size="lg" />
              </div>
            }
          >
            {/* O Empilhador só tem a fila; a API recusa o resto. */}
            {user?.role === 'EMPILHADOR' && pathname !== '/docas' ? <Navigate to="/docas" replace /> : <Outlet />}
          </Suspense>
        </main>

        <nav
          aria-label="Atalhos"
          className="grid shrink-0 auto-cols-fr grid-flow-col border-t border-[var(--color-border)] bg-[var(--color-bg-elevated)] pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          {tabs.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'flex min-h-14 flex-col items-center justify-center gap-1 px-1 text-center text-xs font-medium',
                  isActive ? 'text-[var(--color-primary)]' : 'text-[var(--color-text-muted)]',
                )
              }
            >
              <item.icon className="h-5 w-5" />
              {item.label}
            </NavLink>
          ))}
          <button
            type="button"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
            className="flex min-h-14 flex-col items-center justify-center gap-1 px-1 text-xs font-medium text-[var(--color-text-muted)]"
          >
            <Menu className="h-5 w-5" />
            Menu
          </button>
        </nav>
      </div>

      <Modal open={pwdOpen} onClose={() => setPwdOpen(false)} title="Trocar senha">
        <form onSubmit={onChangePassword} className="space-y-3">
          <Input
            label="Senha atual"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
          <Input
            label="Nova senha"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            minLength={6}
          />
          {pwdError && <p className="text-sm text-[var(--color-danger)]">{pwdError}</p>}
          {pwdOk && <p className="text-sm text-[var(--color-success)]">{pwdOk}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setPwdOpen(false)}>
              Fechar
            </Button>
            <Button type="submit" loading={pwdLoading}>
              Salvar
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
