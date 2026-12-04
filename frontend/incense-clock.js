// Anchor elapsed time to the last observed block. This only expires the display;
// eligibility for the new period must still be read from the contract.
export function periodRemaining(snapshot, now = Date.now()) {
  if (!snapshot || snapshot.day === null) return null;
  const end = Number(snapshot.start + (snapshot.day + 1n) * snapshot.period);
  return Math.max(0, end - snapshot.timestamp - Math.floor(Math.max(0, now - snapshot.loadedAt) / 1000));
}
export function periodExpired(snapshot, now = Date.now()) {
  return periodRemaining(snapshot, now) === 0;
}
