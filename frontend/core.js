import { CONFIG } from './config.js';

export const UNIT = 10n ** 18n;
export const DAY_MS = 86400000;
export const OFFSET_MS = 8 * 3600000;
export const DEMO_ADDRESS = '0x1111111111111111111111111111111111111111';
export const DEMO_REFERRER = '0x2222222222222222222222222222222222222222';

export function beijingDay(timestamp = Date.now()) {
  return Math.floor((timestamp + OFFSET_MS) / DAY_MS);
}
export function dayStart(day) { return day * DAY_MS - OFFSET_MS; }
export function unlockAt(day) { return dayStart(day + 31); }
export function dateLabel(day) {
  return new Date(dayStart(day) + OFFSET_MS).toISOString().slice(0, 10);
}
export function dailyEmission(dayIndex) {
  if (!Number.isSafeInteger(dayIndex) || dayIndex < 0) return 0n;
  return BigInt(CONFIG.initialDailyEmission) * UNIT / (2n ** BigInt(Math.min(4, Math.floor(dayIndex / 365))));
}
export function rewardFor(emission, weight, totalWeight) {
  if (emission < 0n || weight < 0n || totalWeight < 0n || weight > totalWeight) throw new Error('奖励输入无效');
  return totalWeight === 0n ? 0n : emission * weight / totalWeight;
}
export function formatUnits(value, places = 4, group = true) {
  const amount = BigInt(value);
  const sign = amount < 0n ? '-' : '';
  const n = amount < 0n ? -amount : amount;
  const whole = (n / UNIT).toString();
  const digits = group ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole;
  const decimal = (n % UNIT).toString().padStart(18, '0').slice(0, Math.min(18, places)).replace(/0+$/, '');
  return sign + digits + (decimal ? '.' + decimal : '');
}
export function parseUnits(value) {
  if (!/^\d+(\.\d{1,18})?$/.test(value)) throw new Error('金额格式无效');
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * UNIT + BigInt(fraction.padEnd(18, '0'));
}
export function shortAddress(address) { return address ? address.slice(0, 6) + '…' + address.slice(-4) : '未连接'; }
export function isHexAddress(address) { return /^0x[0-9a-fA-F]{40}$/.test(address); }
export function emissionStage(dayIndex) { return Math.min(4, Math.max(0, Math.floor(dayIndex / 365))); }
export function processAmount(pendingWei, reserveWei) {
  const threshold = 1000000000000000n;
  const cap = reserveWei / 100n < 10000000000000000n ? reserveWei / 100n : 10000000000000000n;
  if (pendingWei < threshold || cap < threshold) return 0n;
  return pendingWei < cap ? pendingWei : cap;
}
export function parseAddressList(input, validate = isHexAddress) {
  const items = input.split(/[\s,;，；]+/).map(x => x.trim()).filter(Boolean);
  const unique = [];
  const errors = [];
  const seen = new Set();
  let duplicates = 0;
  for (const address of items) {
    if (!validate(address) || /^0x0{40}$/i.test(address)) { errors.push(address); continue; }
    const key = address.toLowerCase();
    if (seen.has(key)) { duplicates++; continue; }
    seen.add(key); unique.push(address);
  }
  return { addresses: unique, errors, duplicates };
}
export function createDemo(now = Date.now()) {
  const today = beijingDay(now);
  const budget = dailyEmission(45);
  return {
    day: today, participated: false, referrer: null, phase: 2, litAt: 0,
    rows: [
      { day: today - 33, reward: rewardFor(budget,100n,10000n), claimed: false },
      { day: today - 32, reward: rewardFor(budget,100n,10500n), claimed: false },
      { day: today - 12, reward: rewardFor(budget,100n,11000n), claimed: false },
      { day: today - 8, reward: rewardFor(budget,100n,11500n), claimed: false }
    ]
  };
}
export function demoTotals(state, now = Date.now()) {
  const eligible = state.rows.filter(row => !row.claimed && unlockAt(row.day) <= now);
  const locked = state.rows.filter(row => !row.claimed && unlockAt(row.day) > now);
  const claimed = state.rows.filter(row => row.claimed);
  const sum = rows => rows.reduce((n, row) => n + row.reward, 0n);
  const relationships = state.participated ? 2 + (state.referrer ? 1 : 0) : 0;
  const weight = state.participated ? 100 + relationships * 5 : 0;
  const totalWeight = 14060 + (state.participated ? 100 + relationships * 10 : 0);
  return { eligible, locked, claimed, claimable: sum(eligible), lockedAmount: sum(locked), claimedAmount: sum(claimed), weight, totalWeight,
    activeAddresses: 128 + (state.participated ? 1 : 0),
    todayReward: state.participated ? rewardFor(dailyEmission(45), BigInt(weight), BigInt(totalWeight)) : 0n };
}
export function canClaim(row, now = Date.now()) { return !row.claimed && unlockAt(row.day) <= now; }
export function claimDemoRows(state, days, now = Date.now()) {
  const unique = [...new Set(days)];
  const selected = unique.map(day => state.rows.find(row => row.day === day));
  if (!selected.length || selected.some(row => !row || !canClaim(row, now))) throw new Error('所选奖励不可领取');
  const amount = selected.reduce((n, row) => n + row.reward, 0n);
  selected.forEach(row => { row.claimed = true; });
  return amount;
}
export function normalizeError(error) {
  if (error?.code === 4001 || error?.code === 'ACTION_REJECTED') return '你已取消钱包请求。';
  if (error?.code === -32002) return '钱包中已有待处理请求，请先打开钱包完成操作。';
  return '钱包连接暂未完成，请检查钱包后重试。';
}
