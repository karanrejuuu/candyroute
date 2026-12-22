/** Reads "18.5, 73.8" or a full Google Maps link. Short links hide the position, so they return null. */
export function parseLocation(text: string): { lat: number; lng: number } | null {
  let s = text.trim();
  try {
    s = decodeURIComponent(s);
  } catch {
    // Not URL-encoded. Use it as typed.
  }
  const num = "(-?\\d{1,3}(?:\\.\\d+)?)";
  // A place's own pin (!3d..!4d..) is more exact than the centre of the view (@..).
  const m =
    new RegExp(`!3d${num}!4d${num}`).exec(s) ?? new RegExp(`[?&](?:q|query|destination|ll)=${num},\\s*${num}`).exec(s) ??
    new RegExp(`@${num},${num}`).exec(s) ?? new RegExp(`^${num}\\s*,\\s*${num}$`).exec(s);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export const directionsUrl = (p: { lat: number; lng: number }) =>
  `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${p.lat},${p.lng}`;
