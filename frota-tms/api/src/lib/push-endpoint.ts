/** Só serviços de notificação dos navegadores: o servidor não chama um endereço qualquer. */
export function isPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    const hosts = ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];
    return url.protocol === 'https:' && !url.port && hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}
