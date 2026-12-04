// Mining-cycle freshness is separate from incense duration. Eligibility for a
// new period must still be read from the contract after this countdown expires.
export function periodRemaining(snapshot, now = Date.now()) {
  if (!snapshot || snapshot.day === null) return null;
  const end = Number(snapshot.start + (snapshot.day + 1n) * snapshot.period);
  return Math.max(0, end - snapshot.timestamp - Math.floor(Math.max(0, now - snapshot.loadedAt) / 1000));
}
export function periodExpired(snapshot, now = Date.now()) {
  return periodRemaining(snapshot, now) === 0;
}

// Incense is a visual 24-hour window, independent of mining-day settlement.
export const INCENSE_SECONDS = 24 * 60 * 60;
export function incenseRemaining(litAt, nowSeconds) {
  if (!Number.isFinite(litAt) || litAt <= 0 || !Number.isFinite(nowSeconds)) return 0;
  return Math.min(INCENSE_SECONDS, Math.max(0, Math.ceil(litAt + INCENSE_SECONDS - nowSeconds)));
}
export function incenseTimeLabel(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
}
