// The deployed contract retains participation days, not timestamps. Its per-day
// participation flag only changes false -> true. Find that transition to recover
// the exact qualifying block, including payments made outside this DApp.
export async function findParticipationBlock({ latestBlock, lowerBound = 0, hint, participatedAt, blockAt }) {
  if (!Number.isSafeInteger(latestBlock) || latestBlock < 0) throw new Error('Invalid block');
  const validHint = Number.isSafeInteger(hint) && hint >= 0 && hint <= latestBlock;
  if (validHint) {
    try {
      const [current, previous] = await Promise.all([participatedAt(hint), hint === 0 ? false : participatedAt(hint - 1)]);
      if (current && !previous) return blockAt(hint);
    } catch { /* A stale or unreadable hint must not prevent a fresh chain search. */ }
  }
  let low = Math.max(0, Math.min(lowerBound, latestBlock)) - 1, high = latestBlock;
  if (!await participatedAt(high)) throw new Error('Participation not present in snapshot');
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (await participatedAt(middle)) high = middle;
    else low = middle;
  }
  return blockAt(high);
}
