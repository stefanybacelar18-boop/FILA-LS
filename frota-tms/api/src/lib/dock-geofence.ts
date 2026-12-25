export type Geofence = { lat: number; lng: number; radius: number };

export const GEOFENCE_KEY = 'geofence';
export const RADIUS_MIN = 50;
export const RADIUS_MAX = 5000;
/** GPS de celular erra; aceita até esta folga quando o aparelho informa a precisão. */
const ACCURACY_ALLOWANCE = 100;

export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 6_371_000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function checkGeofence(
  fence: Geofence,
  position: { lat: number; lng: number; accuracy?: number },
): { inside: boolean; distance: number } {
  const distance = distanceMeters(fence, position);
  const slack = Math.min(Math.max(position.accuracy ?? 0, 0), ACCURACY_ALLOWANCE);
  return { inside: distance <= fence.radius + slack, distance };
}

export function formatDistance(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}
