export function amount(value, digits = 6) {
  if (value === null || value === undefined) return '—';
  const units = BigInt(value), base = 10n ** 18n;
  const whole = (units / base).toLocaleString('en-US');
  const tail = (units % base).toString().padStart(18, '0').slice(0, digits).replace(/0+$/, '');
  if (units > 0n && units < 10n ** BigInt(18 - digits)) return `<0.${'0'.repeat(digits - 1)}1`;
  return whole + (tail ? '.' + tail : '');
}
export const short = address => address ? `${address.slice(0, 6)}…${address.slice(-4)}` : '—';
export const date = seconds => new Date(Number(seconds) * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
export const weight = value => `${BigInt(value) / 100n}.${(BigInt(value) % 100n).toString().padStart(2, '0')}`;
export function rowState(row, snapshot) {
  if (row.claimed) return 'claimed';
  if (row.day === snapshot.day) return 'estimated';
  return row.unlock <= snapshot.timestamp ? 'claimable' : 'locked';
}
