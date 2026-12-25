// Avisos da fila para o motorista. Só notificações: não guarda páginas nem intercepta a rede.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data.json()
  } catch {
    // Sem conteúdo: mostra o aviso padrão.
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Fila de descarga', {
      body: data.body || 'Abra para ver sua posição.',
      icon: '/favicon.svg',
      tag: 'fila',
      renotify: true,
      requireInteraction: true,
      vibrate: [400, 150, 400, 150, 400],
      data: { url: data.url || '/checkin' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data.url, self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => {
      const page = open.find((c) => c.url === url)
      return page ? page.focus() : self.clients.openWindow(url)
    }),
  )
})
