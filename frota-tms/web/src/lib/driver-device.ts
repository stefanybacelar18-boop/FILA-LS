import { dockPublic } from './dock'

export interface DockConfig {
  gpsRequired: boolean
  pushKey: string | null
}

export interface Position {
  lat: number
  lng: number
  accuracy: number
}

export function currentPosition(): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Este celular não informa a localização. Fale com o operador.'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (err) =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? 'A localização está bloqueada. Libere nas permissões do navegador ou fale com o operador.'
              : 'Não consegui achar sua localização. Ligue o GPS e tente de novo.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    )
  })
}

/** Posição só quando a cerca está ligada: sem cerca, o GPS nem é pedido. */
export async function positionIfRequired(): Promise<Position | undefined> {
  const { gpsRequired } = await dockPublic<DockConfig>('/config')
  return gpsRequired ? currentPosition() : undefined
}

export const canNotify = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** No iPhone, aviso com a tela fechada só existe com a página na Tela de Início. */
export const isIphoneBrowser = () =>
  /iPhone|iPad/.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches

function keyBytes(base64url: string) {
  const text = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(text, (c) => c.charCodeAt(0))
}

/** Liga os avisos deste aparelho para um check-in. */
export async function enableNotifications(token: string): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('Os avisos estão bloqueados. Libere nas permissões do navegador.')
  }
  const { pushKey } = await dockPublic<DockConfig>('/config')
  if (!pushKey) throw new Error('Avisos indisponíveis agora. Deixe esta tela aberta.')
  await navigator.serviceWorker.register('/avisos-sw.js')
  const registration = await navigator.serviceWorker.ready
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey) }))
  await dockPublic(`/entry/${encodeURIComponent(token)}/avisos`, subscription.toJSON())
}

/** Bipe e vibração quando o motorista é chamado com a tela aberta. */
export function ringCall() {
  navigator.vibrate?.([400, 150, 400, 150, 400])
  try {
    const audio = new AudioContext()
    for (const [i, frequency] of [880, 660, 880, 660].entries()) {
      const tone = audio.createOscillator()
      tone.frequency.value = frequency
      tone.connect(audio.destination)
      tone.start(audio.currentTime + i * 0.35)
      tone.stop(audio.currentTime + i * 0.35 + 0.25)
    }
    setTimeout(() => void audio.close(), 2500)
  } catch {
    // Navegador bloqueou o som: ficam a vibração e a tela.
  }
}
