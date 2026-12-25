import { lazy, Suspense, useEffect, type ComponentType, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from './stores/auth'
import { AppLayout } from './components/layout/AppLayout'
import { RealtimeProvider } from './components/RealtimeProvider'
import { FirstRouteNotifier } from './components/FirstRouteNotifier'
import { Spinner } from './components/ui'
import type { Role } from './types'

import { startRenderKeepAlive } from './lib/render-keepalive'

/** Cada tela baixa só quando é aberta: o motorista não carrega gráficos e telas do Admin. */
function page<M extends Record<K, ComponentType>, K extends string>(load: () => Promise<M>, name: K) {
  return lazy(async () => ({ default: (await load())[name] }))
}
const DockHistory = page(() => import('./pages/DockHistory'), 'DockHistory')
const DockSettings = page(() => import('./pages/DockSettings'), 'DockSettings')
const Today = page(() => import('./pages/Today'), 'Today')
const Login = page(() => import('./pages/Login'), 'Login')
const Dashboard = page(() => import('./pages/Dashboard'), 'Dashboard')
const Fleet = page(() => import('./pages/Fleet'), 'Fleet')
const FleetDetail = page(() => import('./pages/FleetDetail'), 'FleetDetail')
const Dealerships = page(() => import('./pages/Dealerships'), 'Dealerships')
const Drivers = page(() => import('./pages/Drivers'), 'Drivers')
const RoutesPage = page(() => import('./pages/Routes'), 'Routes')
const RouteForm = page(() => import('./pages/RouteForm'), 'RouteForm')
const AssignPlates = page(() => import('./pages/AssignPlates'), 'AssignPlates')
const Trips = page(() => import('./pages/Trips'), 'Trips')
const Returns = page(() => import('./pages/Returns'), 'Returns')
const History = page(() => import('./pages/History'), 'History')
const Reports = page(() => import('./pages/Reports'), 'Reports')
const Pernoites = page(() => import('./pages/Pernoites'), 'Pernoites')
const Users = page(() => import('./pages/Users'), 'Users')
const Audit = page(() => import('./pages/Audit'), 'Audit')
const Search = page(() => import('./pages/Search'), 'Search')
const Maintenance = page(() => import('./pages/Maintenance'), 'Maintenance')
const Justifications = page(() => import('./pages/Justifications'), 'Justifications')
const MyRoute = page(() => import('./pages/MyRoute'), 'MyRoute')
const ImportChronus = page(() => import('./pages/ImportChronus'), 'ImportChronus')
const CargoLookup = page(() => import('./pages/CargoLookup'), 'CargoLookup')
const DockBoard = page(() => import('./pages/DockBoard'), 'DockBoard')
const DockCheckin = page(() => import('./pages/DockCheckin'), 'DockCheckin')
const DockTrack = page(() => import('./pages/DockTrack'), 'DockTrack')
const DockTv = page(() => import('./pages/DockTv'), 'DockTv')

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 20_000,
    },
  },
})

function AuthGate({ children }: { children: ReactNode }) {
  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)
  const hydrated = useAuthStore((s) => s.hydrated)
  const hydrate = useAuthStore((s) => s.hydrate)

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner size="lg" />
      </div>
    )
  }

  if (!token || !user) return <Navigate to="/login" replace />
  return children
}

function RoleGate({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const hasRole = useAuthStore((s) => s.hasRole)
  if (!hasRole(...roles)) return <Navigate to="/" replace />
  return children
}

function HomeRedirect() {
  const role = useAuthStore((s) => s.user?.role)
  if (role === 'EMPILHADOR') return <Navigate to="/docas" replace />
  if (role === 'OPERACAO') return <Navigate to="/definir-placas" replace />
  return <Navigate to="/hoje" replace />
}

export default function App() {
  useEffect(() => startRenderKeepAlive(), [])

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <RealtimeProvider>
          <Suspense
            fallback={
              <div className="flex min-h-dvh items-center justify-center">
                <Spinner size="lg" />
              </div>
            }
          >
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/meu-roteiro" element={<MyRoute />} />
            <Route path="/checkin" element={<DockCheckin />} />
            <Route path="/fila/:token" element={<DockTrack />} />
            <Route path="/tv" element={<DockTv />} />
            <Route
              element={
                <AuthGate>
                  <AppLayout />
                  <FirstRouteNotifier />
                </AuthGate>
              }
            >
              <Route index element={<HomeRedirect />} />
              <Route path="mesa" element={<Navigate to="/roteiros" replace />} />
              <Route path="meu-dia" element={<Navigate to="/roteiros" replace />} />
              <Route path="planejamento" element={<Navigate to="/roteiros" replace />} />
              <Route path="hoje" element={<Today />} />
              <Route path="alertas" element={<Navigate to="/hoje" replace />} />
              <Route path="dashboard" element={<Dashboard />} />
              <Route path="frota" element={<Fleet />} />
              <Route path="frota/:id" element={<FleetDetail />} />
              <Route path="concessionarias" element={<Dealerships />} />
              <Route path="motoristas" element={<Drivers />} />
              <Route path="roteiros" element={<RoutesPage />} />
              <Route
                path="roteiros/importar-chronus"
                element={
                  <RoleGate roles={['ADMIN']}>
                    <ImportChronus />
                  </RoleGate>
                }
              />
              <Route
                path="roteiros/novo"
                element={
                  <RoleGate roles={['ADMIN']}>
                    <RouteForm />
                  </RoleGate>
                }
              />
              <Route
                path="roteiros/:id"
                element={
                  <RoleGate roles={['ADMIN']}>
                    <RouteForm />
                  </RoleGate>
                }
              />
              <Route
                path="definir-placas"
                element={
                  <RoleGate roles={['ADMIN', 'OPERACAO']}>
                    <AssignPlates />
                  </RoleGate>
                }
              />
              <Route
                path="docas"
                element={
                  <RoleGate roles={['ADMIN', 'OPERACAO', 'EMPILHADOR']}>
                    <DockBoard />
                  </RoleGate>
                }
              />
              <Route
                path="docas/historico"
                element={
                  <RoleGate roles={['ADMIN', 'OPERACAO']}>
                    <DockHistory />
                  </RoleGate>
                }
              />
              <Route
                path="docas/ajustes"
                element={
                  <RoleGate roles={['ADMIN']}>
                    <DockSettings />
                  </RoleGate>
                }
              />
              <Route path="viagens" element={<Trips />} />
              <Route
                path="retornos"
                element={
                  <RoleGate roles={['ADMIN', 'OPERACAO']}>
                    <Returns />
                  </RoleGate>
                }
              />
              <Route
                path="manutencao"
                element={
                  <RoleGate roles={['ADMIN', 'OPERACAO']}>
                    <Maintenance />
                  </RoleGate>
                }
              />
              <Route
                path="justificativas"
                element={
                  <RoleGate roles={['ADMIN', 'OPERACAO']}>
                    <Justifications />
                  </RoleGate>
                }
              />
              <Route
                path="chassi"
                element={
                  <RoleGate roles={['ADMIN', 'OPERACAO', 'CONSULTA']}>
                    <CargoLookup />
                  </RoleGate>
                }
              />
              <Route path="historico" element={<History />} />
              <Route
                path="pernoites"
                element={
                  <RoleGate roles={['ADMIN', 'CONSULTA']}>
                    <Pernoites />
                  </RoleGate>
                }
              />
              <Route path="relatorios" element={<Reports />} />
              <Route
                path="usuarios"
                element={
                  <RoleGate roles={['ADMIN']}>
                    <Users />
                  </RoleGate>
                }
              />
              <Route
                path="auditoria"
                element={
                  <RoleGate roles={['ADMIN']}>
                    <Audit />
                  </RoleGate>
                }
              />
              <Route path="busca" element={<Search />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </RealtimeProvider>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
