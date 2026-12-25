import webpush from 'web-push';
import { prisma } from './prisma';
import { GEOFENCE_KEY, type Geofence } from './dock-geofence';

const VAPID_KEY = 'vapid';

async function read<T>(key: string): Promise<T | null> {
  const row = await prisma.dockSetting.findFirst({ where: { key } });
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

/** Sem cerca gravada, o check-in funciona sem GPS. */
export const readGeofence = () => read<Geofence>(GEOFENCE_KEY);

export async function saveGeofence(fence: Geofence | null): Promise<void> {
  if (!fence) {
    await prisma.dockSetting.deleteMany({ where: { key: GEOFENCE_KEY } });
    return;
  }
  const value = JSON.stringify(fence);
  await prisma.dockSetting.upsert({
    where: { key: GEOFENCE_KEY },
    create: { key: GEOFENCE_KEY, value },
    update: { value },
  });
}

type VapidKeys = { publicKey: string; privateKey: string };
let vapid: Promise<VapidKeys> | null = null;

async function loadVapid(): Promise<VapidKeys> {
  const saved = await read<VapidKeys>(VAPID_KEY);
  if (saved) return saved;
  try {
    const value = JSON.stringify(webpush.generateVAPIDKeys());
    await prisma.dockSetting.create({ data: { key: VAPID_KEY, value } });
  } catch {
    // Outro processo criou primeiro: vale a chave dele.
  }
  const keys = await read<VapidKeys>(VAPID_KEY);
  if (!keys) throw new Error('Chaves de notificação indisponíveis');
  return keys;
}

/** Chaves criadas no primeiro uso e guardadas no banco: nada a configurar no Render. */
export function vapidKeys(): Promise<VapidKeys> {
  vapid ??= loadVapid().catch((err) => {
    vapid = null;
    throw err;
  });
  return vapid;
}

/** Avisa os aparelhos do motorista. Falha aqui nunca impede a chamada na fila. */
export async function notifyDriver(
  entry: { id: string; token: string },
  message: { title: string; body: string },
): Promise<void> {
  try {
    const targets = await prisma.dockPush.findMany({ where: { entryId: entry.id } });
    if (targets.length === 0) return;
    const keys = await vapidKeys();
    const payload = JSON.stringify({ ...message, url: `/fila/${entry.token}` });
    await Promise.all(
      targets.map(async (t) => {
        try {
          await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, {
            TTL: 3600,
            urgency: 'high',
            timeout: 10_000,
            vapidDetails: { subject: 'https://frota-tms.onrender.com', ...keys },
          });
        } catch (err) {
          const code = (err as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await prisma.dockPush.deleteMany({ where: { id: t.id } });
          else console.warn('Aviso ao motorista não enviado:', code ?? (err as Error).message);
        }
      }),
    );
  } catch (err) {
    console.warn('Aviso ao motorista (ignorado):', (err as Error).message);
  }
}
