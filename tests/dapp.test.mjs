import test from 'node:test';
import assert from 'node:assert/strict';
import { amount, date, rowState } from '../dapp/format.js';

test('18-decimal entitlements retain integer precision; tiny positive values never display as zero', () => {
  assert.equal(amount(10000123456789012345678n, 18), '10,000.123456789012345678');
  assert.equal(amount(1n), '<0.000001');
  assert.equal(amount(1n, 18), '0.000000000000000001');
  assert.equal(amount(0n), '0');
  assert.equal(amount(undefined), '—');
});
test('estimated, locked, mature and claimed rows obey the chain timestamp at the exact boundary', () => {
  const row = { day: 0n, unlock: 1798905600, claimed: false };
  assert.equal(rowState(row, { day: 0n, timestamp: 1796227201 }), 'estimated');
  assert.equal(rowState(row, { day: 30n, timestamp: row.unlock - 1 }), 'locked');
  assert.equal(rowState(row, { day: 31n, timestamp: row.unlock }), 'claimable');
  assert.equal(rowState({ ...row, claimed: true }, { day: 31n, timestamp: row.unlock }), 'claimed');
  assert.match(date(1796227200), /2026\/12\/03 00:00/);
});
