import test from 'node:test';
import assert from 'node:assert/strict';
import { requireTestnet, normalizedRuntime, requireMatchingRuntime, nextBeijingMidnight, parseStart } from '../testnet/safety.js';

test('wallet guard rejects mainnet and unknown chains before a transaction can be prepared', async () => {
  for (const chain of ['0x38', '0x1', '0x7a69']) {
    const calls = [];
    await assert.rejects(requireTestnet({ request: async request => { calls.push(request.method); return chain; } }));
    assert.deepEqual(calls, ['eth_chainId']);
  }
  await requireTestnet({ request: async () => '0x61' });
});

test('runtime validation masks only compiler-declared immutable bytes', () => {
  const artifact = { deployedBytecode: '0x6000000061', immutableReferences: { key: [{ start: 1, length: 3 }] } };
  requireMatchingRuntime('0x60abcdef61', artifact);
  assert.throws(() => requireMatchingRuntime('0x61abcdef61', artifact));
  assert.throws(() => requireMatchingRuntime('0x60abcdef6100', artifact));
  assert.throws(() => normalizedRuntime('0x'));
  assert.throws(() => normalizedRuntime('0x6000', { key: [{ start: 1, length: 2 }] }));
});

test('scheduled start uses future Beijing midnight independently of browser timezone', () => {
  const timestamp = Date.parse('2026-12-02T12:00:00+08:00') / 1000;
  assert.equal(nextBeijingMidnight(timestamp), Date.parse('2026-12-03T00:00:00+08:00') / 1000);
  assert.equal(parseStart('2026-12-03T00:00', timestamp), nextBeijingMidnight(timestamp));
  assert.throws(() => parseStart('2026-12-02T00:00', timestamp));
  assert.throws(() => parseStart('2026-12-03T01:00', timestamp));
});
