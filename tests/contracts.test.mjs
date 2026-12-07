import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import hre from 'hardhat';
import { BrowserProvider, Contract, ContractFactory, parseEther, ZeroAddress } from 'ethers';
import { BSC_NETWORKS } from '../config/bsc-networks.mjs';
import { preflight } from '../scripts/bsc-preflight.mjs';
import { installPancakeFixture } from '../scripts/install-pancake-fixture.mjs';

const E = parseEther;
const DAY = 86400;
const PAY = E('0.001');
const SINK = '0x000000000000000000000000000000000000dEaD';
const artifact = name => JSON.parse(fs.readFileSync(`artifacts/contracts/${name}.json`, 'utf8'));
const external = (pkg, name) => JSON.parse(fs.readFileSync(`node_modules/@uniswap/${pkg}/build/${name}.json`, 'utf8'));
let connection, provider, signers, addresses, mining, token, oracle, pair, router, factory, weth, start, snap;
const rpc = (method, params = []) => connection.provider.request({ method, params });
const send = async promise => (await promise).wait();
const jump = async time => { await rpc('evm_setNextBlockTimestamp', [Number(time)]); await rpc('evm_mine'); };
const now = async () => Number((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp);
const reject = async promise => assert.rejects(async () => { const result = await promise; if (result?.wait) await result.wait(); });
async function deploy(art, args = [], signer = signers[0]) {
  const bytecode = art.bytecode.startsWith('0x') ? art.bytecode : `0x${art.bytecode}`;
  const instance = await new ContractFactory(art.abi, bytecode, signer).deploy(...args);
  await instance.waitForDeployment();
  return instance;
}
async function attachMining(instance) {
  mining = instance;
  token = new Contract(await mining.token(), artifact('CaiToken').abi, signers[0]);
  oracle = new Contract(await mining.oracle(), artifact('CaiTwapOracle').abi, signers[0]);
  pair = new Contract(await mining.pair(), external('v2-core', 'UniswapV2Pair').abi, signers[0]);
}
async function startMining(publicPhase = true) {
  if (!await mining.poolInitialized()) await send(mining.initializePool({ value: E('1') }));
  start = Math.floor(((await now()) + 28800) / DAY + 1) * DAY - 28800;
  await send(mining.scheduleMining(start));
  await jump(start);
  if (publicPhase) await send(mining.openPublicMining());
}
async function pay(index, value = PAY, sponsor = ZeroAddress, auto = false) {
  return send(mining.connect(signers[index]).participate(sponsor, { value, gasLimit: auto ? 1_500_000 : 600_000 }));
}
async function warm() {
  await send(oracle.update());
  await jump((await now()) + 1801);
  await send(oracle.update());
}
async function buy(index, amount = '0.01', receiver = addresses[index]) {
  return send(router.connect(signers[index]).swapExactETHForTokens(0, [await weth.getAddress(), await token.getAddress()], receiver, (await now()) + 600, { value: E(amount), gasLimit: 600_000 }));
}
async function accounting() {
  assert.equal(await provider.getBalance(await mining.getAddress()), await mining.pendingBNB() + await mining.liquidityBNB());
  assert.equal(await mining.totalReceivedBNB(), await mining.pendingBNB() + await mining.liquidityBNB() + await mining.totalLiquidityBNBSpent());
  assert.equal(await pair.balanceOf(SINK), await mining.totalLPLocked());
  assert.equal(await token.allowance(await mining.getAddress(), await mining.router()), 0n);
}

before(async () => {
  const forkName = process.env.CAI_FORK_NETWORK;
  let forkConfig;
  if (forkName) {
    forkConfig = BSC_NETWORKS[forkName];
    if (!forkConfig) throw new Error('Unknown fork network');
    const verified = await preflight(forkName, process.env.CAI_BSC_RPC, process.env.CAI_FORK_BLOCK);
    fs.mkdirSync('artifacts/bsc', { recursive: true });
    fs.writeFileSync(`artifacts/bsc/${forkName}-fork-source.json`, JSON.stringify(verified, null, 2));
    console.log(`Read-only ${forkName} fork at block ${verified.blockNumber}; all transactions stay local`);
    connection = await hre.network.create({ network: 'localtest', override: {
      forking: { url: verified.rpcUrl, blockNumber: verified.blockNumber },
    } });
  } else {
    connection = await hre.network.create('localtest');
    if (process.env.CAI_RUNTIME_NETWORK) {
      forkConfig = await installPancakeFixture(connection, process.env.CAI_RUNTIME_NETWORK);
      console.log(`Verified ${process.env.CAI_RUNTIME_NETWORK} PancakeSwap runtime code on a fresh local state (not a full fork)`);
    }
  }
  provider = new BrowserProvider(connection.provider, undefined, { cacheTimeout: -1 });
  provider.pollingInterval = 10;
  signers = await Promise.all(Array.from({ length: 110 }, (_, i) => provider.getSigner(i)));
  addresses = await Promise.all(signers.map(signer => signer.getAddress()));
  if (forkConfig) {
    factory = new Contract(forkConfig.factory, external('v2-core', 'UniswapV2Factory').abi, signers[0]);
    weth = new Contract(forkConfig.wrappedNative, external('v2-periphery', 'WETH9').abi, signers[0]);
    router = new Contract(forkConfig.router, external('v2-periphery', 'UniswapV2Router02').abi, signers[0]);
  } else {
    factory = await deploy(external('v2-core', 'UniswapV2Factory'), [addresses[0]]);
    weth = await deploy(external('v2-periphery', 'WETH9'));
    router = await deploy(external('v2-periphery', 'UniswapV2Router02'), [await factory.getAddress(), await weth.getAddress()]);
  }
  await attachMining(await deploy(artifact('CaiMining'), [addresses[0], addresses[0], addresses[0], await router.getAddress()]));
  snap = await rpc('evm_snapshot');
});
beforeEach(async () => { await rpc('evm_revert', [snap]); snap = await rpc('evm_snapshot'); });
after(async () => { provider?.destroy(); await connection?.close(); });

test('initial issuance, controller-only mint, owner permissions and initial LP custody', async () => {
  assert.equal(await token.name(), '財'); assert.equal(await token.symbol(), '財');
  assert.equal(await token.decimals(), 18n);
  assert.equal(await token.totalSupply(), E('2000000'));
  assert.equal(await token.balanceOf(addresses[0]), E('1000000'));
  assert.equal(await token.balanceOf(await mining.getAddress()), E('1000000'));
  await reject(token.mintReward(addresses[0], 1));
  await reject(token.openTrading());
  await reject(mining.connect(signers[1]).initializePool({ value: E('1') }));
  await reject(mining.initializePool({ value: PAY }));
  await send(mining.initializePool({ value: E('1') }));
  assert.equal(await token.balanceOf(await pair.getAddress()), E('1000000'));
  assert.equal(await token.balanceOf(await mining.getAddress()), 0n);
  assert.ok(await pair.balanceOf(addresses[0]) > 0n);
  assert.equal(await pair.balanceOf(SINK), 0n);
  await reject(mining.initializePool({ value: E('1') }));
  await reject(mining.renounceOwnership());
  await send(mining.transferOwnership(addresses[1]));
  await reject(mining.connect(signers[2]).acceptOwnership());
  await send(mining.connect(signers[1]).acceptOwnership());
  assert.equal(await mining.owner(), addresses[1]);
});

test('future Beijing midnight schedule, stage rejection and independent mutable whitelists', async () => {
  await reject(mining.scheduleMining((await now()) + DAY));
  await reject(pay(1));
  assert.equal(await mining.pendingBNB(), 0n);
  await send(mining.initializePool({ value: E('1') }));
  start = Math.floor(((await now()) + 28800) / DAY + 1) * DAY - 28800;
  await reject(mining.scheduleMining(start + 1));
  await send(mining.scheduleMining(start));
  await reject(mining.scheduleMining(start + DAY));
  await reject(mining.openPublicMining());
  await send(mining.setMiningWhitelist([addresses[1], addresses[2]], true));
  await send(mining.setEarlyBuyers([addresses[3]], true));
  await jump(start - 1);
  assert.equal(await mining.phase(), 0n);
  await jump(start);
  assert.equal(await mining.phase(), 1n);
  await reject(pay(3));
  await reject(pay(3, 1n));
  assert.equal(await mining.totalReceivedBNB(), 0n);
  await pay(1);
  assert.equal(await token.earlyBuyer(addresses[1]), false);
  await send(mining.setMiningWhitelist([addresses[1]], false));
  await reject(pay(1));
  await reject(mining.openTrading());
  await reject(mining.connect(signers[2]).openPublicMining());
  await send(mining.openPublicMining());
  await pay(3);
  assert.equal(await mining.participants(0), 2n);
  await reject(token.transfer(addresses[1], 1));
  await send(mining.openTrading());
  await send(token.transfer(addresses[1], E('5')));
  assert.equal(await token.balanceOf(addresses[1]), E('5'));
  await reject(mining.openPublicMining());
  await reject(mining.openTrading());
});

test('single-transfer threshold, repeated/excess deposits and native receive share one ledger', async () => {
  await startMining();
  await pay(1, E('0.0006')); await pay(1, E('0.0006'));
  assert.equal(await mining.participants(0), 0n);
  await pay(1, E('0.02')); await pay(1, PAY);
  await send(signers[2].sendTransaction({ to: await mining.getAddress(), value: PAY, gasLimit: 600_000 }));
  assert.equal(await mining.participants(0), 2n);
  assert.equal(await mining.totalWeight(0), 200n);
  assert.equal(await mining.pendingBNB(), E('0.0232'));
  await reject(signers[2].sendTransaction({ to: await mining.getAddress(), data: '0x12345678', value: PAY, gasLimit: 600_000 }));
  await jump(start + DAY);
  await pay(1);
  assert.equal(await mining.participants(1), 1n);
  assert.equal(await mining.uniqueParticipants(), 2n);
  assert.equal(await mining.totalParticipations(), 3n);
  assert.deepEqual(Array.from(await mining.participationDays(addresses[1], 0, 200)), [0n, 1n]);
  assert.deepEqual(Array.from(await mining.participationDays(addresses[1], 1, 1)), [1n]);
  assert.equal(await mining.referrer(addresses[2]), ZeroAddress);
  await accounting();
});

test('stacked direct bonuses are independent of binding and participation order', async () => {
  await startMining();
  await pay(2); await pay(3, PAY, addresses[1]);
  await send(mining.connect(signers[2]).bindReferrer(addresses[1]));
  assert.equal(await mining.totalWeight(0), 200n);
  await pay(1, PAY, addresses[4]);
  assert.equal(await mining.totalWeight(0), 320n);
  await pay(4);
  const weights = await Promise.all([1, 2, 3, 4].map(i => mining.weightOf(addresses[i], 0)));
  assert.deepEqual(weights, [115n, 105n, 105n, 105n]);
  assert.equal(await mining.totalWeight(0), 430n);
  await pay(2); assert.equal(await mining.totalWeight(0), 430n);
  await reject(mining.connect(signers[2]).bindReferrer(addresses[5]));
  await reject(mining.connect(signers[4]).bindReferrer(addresses[2]));
  await reject(mining.connect(signers[5]).bindReferrer(addresses[5]));
});

test('late bind applies today, never retroactively; inactive side earns no bonus', async () => {
  await startMining(); await pay(1); await pay(2);
  await jump(start + DAY);
  await pay(1); await pay(2);
  await send(mining.connect(signers[2]).bindReferrer(addresses[1]));
  assert.equal(await mining.weightOf(addresses[1], 0), 100n);
  assert.equal(await mining.weightOf(addresses[2], 0), 100n);
  assert.equal(await mining.rewardOf(addresses[2], 0), E('5000'));
  assert.equal(await mining.totalWeight(1), 210n);
  await jump(start + DAY * 2); await pay(2);
  assert.equal(await mining.weightOf(addresses[2], 2), 100n);
  assert.equal(await mining.weightOf(addresses[1], 2), 0n);
  await jump(start + DAY * 3); await pay(1);
  assert.equal(await mining.weightOf(addresses[1], 3), 100n);
});

test('large referral fan-out and deep cycle checks do not enumerate descendants', async () => {
  await startMining();
  for (let i = 2; i < 52; i++) await pay(i, PAY, addresses[1]);
  const receipt = await pay(1);
  assert.equal(await mining.weightOf(addresses[1], 0), 350n);
  assert.equal(await mining.totalWeight(0), 5600n);
  assert.ok(receipt.gasUsed < 400_000n, `parent gas ${receipt.gasUsed}`);
  for (let i = 52; i < 100; i++) await send(mining.connect(signers[i]).bindReferrer(addresses[i + 1]));
  await reject(mining.connect(signers[100]).bindReferrer(addresses[52]));
});

test('deterministic randomized referral forest matches independent daily allocation model', async () => {
  await startMining();
  let randomState = 77213;
  const rand = n => { randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0; return randomState % n; };
  const parents = new Map();
  for (let d = 0; d < 4; d++) {
    if (d) await jump(start + d * DAY);
    const active = new Set();
    const actions = [];
    for (let i = 1; i <= 18; i++) {
      if (rand(3) !== 0) actions.push({ type: 'pay', i });
      if (i > 1 && !parents.has(i) && rand(2) === 0) actions.push({ type: 'bind', i, p: 1 + rand(i - 1) });
    }
    for (let i = actions.length - 1; i > 0; i--) { const j = rand(i + 1); [actions[i], actions[j]] = [actions[j], actions[i]]; }
    for (const action of actions) {
      if (action.type === 'pay') { await pay(action.i); active.add(action.i); }
      else {
        await send(mining.connect(signers[action.i]).bindReferrer(addresses[action.p]));
        parents.set(action.i, action.p);
      }
    }
    const weights = new Map([...active].map(i => [i, 100n]));
    for (const [child, parent] of parents) if (active.has(child) && active.has(parent)) {
      weights.set(child, weights.get(child) + 5n); weights.set(parent, weights.get(parent) + 5n);
    }
    const total = [...weights.values()].reduce((a, b) => a + b, 0n);
    assert.equal(await mining.totalWeight(d), total);
    let allocated = 0n;
    for (let i = 1; i <= 18; i++) {
      const expected = weights.get(i) ?? 0n;
      assert.equal(await mining.weightOf(addresses[i], d), expected);
      const reward = total === 0n ? 0n : E('10000') * expected / total;
      assert.equal(await mining.rewardOf(addresses[i], d), reward); allocated += reward;
    }
    assert.ok(allocated <= E('10000'));
    assert.ok(E('10000') - allocated < BigInt(active.size));
  }
});

test('calendar halves at 365-day boundaries and stops at 625; empty days never carry', async () => {
  for (const [d, expected] of [[0, '10000'], [364, '10000'], [365, '5000'], [729, '5000'], [730, '2500'], [1095, '1250'], [1460, '625'], [100000, '625']]) {
    assert.equal(await mining.rewardBudget(d), E(expected));
  }
  await startMining();
  await jump(start + 365 * DAY); await pay(1);
  assert.equal(await mining.rewardOf(addresses[1], 365), E('5000'));
  assert.equal(await mining.rewardOf(addresses[1], 364), 0n);
  assert.equal(await token.totalSupply(), E('2000000'));
  await jump(start + 396 * DAY);
  await send(mining.connect(signers[1]).claim([365]));
  assert.equal(await token.balanceOf(addresses[1]), E('5000'));
  assert.deepEqual(Array.from(await mining.rewardBudgetBounds()), [0n, 0n]);
});

test('exact end-of-day +30-day maturity, claim replay protection, rounding dust and supply', async () => {
  await startMining(); await pay(1); await pay(2); await pay(3);
  const each = E('10000') / 3n;
  assert.equal(await mining.unlockAt(0), BigInt(start + 31 * DAY));
  await jump(start + 31 * DAY - 2);
  await reject(mining.connect(signers[1]).claim([0], { gasLimit: 300_000 }));
  await jump(start + 31 * DAY);
  await reject(mining.connect(signers[1]).claim([0, 0], { gasLimit: 500_000 }));
  assert.equal(await mining.claimed(0, addresses[1]), false);
  for (const i of [1, 2, 3]) await send(mining.connect(signers[i]).claim([0]));
  assert.equal(await token.totalSupply(), E('2000000') + each * 3n);
  assert.equal(E('10000') - await mining.claimedForDay(0), 1n);
  assert.deepEqual(Array.from(await mining.rewardBudgetBounds()), [0n, 1n]);
  await reject(mining.connect(signers[1]).claim([0]));
  await reject(mining.connect(signers[4]).claim([0]));
  await reject(token.connect(signers[1]).transfer(addresses[4], 1));
});

test('batch vs individual claims are identical, historical rewards survive halvings', async () => {
  await startMining(); await pay(1); await pay(2);
  await jump(start + DAY); await pay(1); await pay(2);
  await jump(start + 800 * DAY);
  await send(mining.connect(signers[1]).claim([0, 1]));
  await send(mining.connect(signers[2]).claim([1]));
  await send(mining.connect(signers[2]).claim([0]));
  assert.equal(await token.balanceOf(addresses[1]), E('10000'));
  assert.equal(await token.balanceOf(addresses[2]), E('10000'));
  assert.equal(await mining.totalClaimed(), E('20000'));
});

test('early buys require separate whitelist; selling, wallet transfers and alternate pools remain closed', async () => {
  await startMining();
  await send(mining.setMiningWhitelist([addresses[1]], true));
  await reject(buy(1));
  await send(mining.setEarlyBuyers([addresses[2]], true));
  await buy(2, '0.2');
  const held = await token.balanceOf(addresses[2]);
  assert.ok(held > 0n);
  assert.equal(await mining.participants(0), 0n);
  await reject(token.connect(signers[2]).transfer(addresses[3], held));
  await reject(token.transfer(addresses[2], 1));
  await send(token.connect(signers[2]).approve(await router.getAddress(), held));
  await reject(router.connect(signers[2]).swapExactTokensForETH(held, 0, [await token.getAddress(), await weth.getAddress()], addresses[2], (await now()) + 600, { gasLimit: 400_000 }));
  const otherWeth = await deploy(external('v2-periphery', 'WETH9'));
  await send(factory.createPair(await token.getAddress(), await otherWeth.getAddress()));
  const otherPair = await factory.getPair(await token.getAddress(), await otherWeth.getAddress());
  await reject(token.connect(signers[2]).transfer(otherPair, held));
  await send(mining.openTrading());
  await send(token.connect(signers[2]).transfer(addresses[3], 100n));
  assert.equal(await token.balanceOf(addresses[3]), 100n);
  await send(router.connect(signers[2]).swapExactTokensForETH(held - 100n, 0, [await token.getAddress(), await weth.getAddress()], addresses[2], (await now()) + 600, { gasLimit: 400_000 }));
});

test('real V2 swap/add locks LP, respects batch cap and retains pairing change', async () => {
  await startMining(); await warm();
  const initialLP = await pair.balanceOf(addresses[0]);
  await pay(1, E('0.1'), ZeroAddress, true);
  assert.equal(await mining.participants(0), 1n);
  assert.equal(await mining.pendingBNB(), E('0.09'));
  assert.ok(await mining.liquidityBNB() > 0n);
  assert.ok(await pair.balanceOf(SINK) > 0n);
  assert.equal(await pair.balanceOf(addresses[0]), initialLP);
  assert.ok(await mining.totalLiquidityBNBSpent() <= E('0.01'));
  await accounting();
  const spentBefore = await mining.totalLiquidityBNBSpent();
  const retried = await send(mining.connect(signers[3]).processLiquidity({ gasLimit: 1_100_000 }));
  const deferred = retried.logs.map(log => { try { return mining.interface.parseLog(log); } catch { return null; } }).find(log => log?.name === 'ProcessingDeferred');
  assert.equal(deferred, undefined, deferred?.args?.reason);
  assert.ok(await mining.totalLiquidityBNBSpent() > spentBefore);
  assert.ok(await mining.totalLiquidityBNBSpent() - spentBefore <= E('0.01'));
  assert.equal(await mining.participants(0), 1n);
  assert.equal(await mining.participated(0, addresses[3]), false);
  await accounting();
});

test('oracle warm-up/staleness defers processing; subsequent deposit and public retry recover', async () => {
  // Initialize the pool shortly before mining starts so the first payment is
  // always inside the cold observation window, regardless of the CI clock.
  const coldStart = Math.floor(((await now()) + 28800) / DAY + 2) * DAY - 28800;
  await jump(coldStart - 120);
  await startMining();
  assert.equal(start, coldStart);
  assert.ok(BigInt(await now()) - await oracle.lastObservationAt() < await oracle.MIN_WINDOW());
  await pay(1, PAY, ZeroAddress, true);
  assert.equal(await mining.pendingBNB(), PAY);
  assert.equal(await pair.balanceOf(SINK), 0n);
  await jump((await now()) + 1801);
  await pay(1, 1n, ZeroAddress, true);
  assert.ok(await pair.balanceOf(SINK) > 0n);
  assert.equal(await mining.participants(0), 1n);
  await jump((await now()) + 7201);
  const spent = await mining.totalLiquidityBNBSpent();
  await pay(2, PAY, ZeroAddress, true);
  assert.equal(await mining.totalLiquidityBNBSpent(), spent);
  await jump((await now()) + 1801);
  await send(mining.processLiquidity({ gasLimit: 1_100_000 }));
  assert.ok(await mining.totalLiquidityBNBSpent() > spent);
  await accounting();
});

test('spot/TWAP deviation blocks processing and market trades do not trigger pending BNB', async () => {
  await startMining(); await warm();
  await send(mining.setEarlyBuyers([addresses[2]], true));
  await pay(1);
  const pending = await mining.pendingBNB();
  await buy(2, '0.2');
  assert.equal(await mining.pendingBNB(), pending);
  await pay(3, PAY, ZeroAddress, true);
  assert.equal(await mining.pendingBNB(), PAY * 2n);
  assert.equal(await mining.participants(0), 2n);
  assert.equal(await pair.balanceOf(SINK), 0n);
  await jump((await now()) + 1801);
  await send(mining.processLiquidity({ gasLimit: 1_100_000 }));
  assert.ok(await pair.balanceOf(SINK) > 0n);
  await accounting();
});

test('outer out-of-gas reverts the whole payment; insufficient optional processing gas safely defers', async () => {
  await startMining(); await warm();
  await reject(mining.connect(signers[1]).participate(ZeroAddress, { value: PAY, gasLimit: 50_000 }));
  assert.equal(await mining.participants(0), 0n);
  assert.equal(await mining.pendingBNB(), 0n);
  await pay(1);
  assert.equal(await mining.participants(0), 1n);
  assert.equal(await mining.pendingBNB(), PAY);
  await reject(mining.processLiquidity({ gasLimit: 100_000 }));
  await reject(mining.processIsolated());
  const estimatedGas = await mining.processLiquidity.estimateGas();
  await send(mining.processLiquidity({ gasLimit: estimatedGas }));
  assert.ok(await pair.balanceOf(SINK) > 0n);
  await accounting();
});

test('add failure, huge revert data and gas exhaustion all roll back swap while preserving eligibility', async () => {
  const original = mining;
  try {
    const adversary = await deploy(artifact('AdversarialRouter'), [await router.getAddress()]);
    await attachMining(await deploy(artifact('CaiMining'), [addresses[0], addresses[0], addresses[0], await adversary.getAddress()]));
    await startMining(); await warm();
    const reserves = Array.from(await pair.getReserves()).slice(0, 2);
    for (const mode of [1, 2, 3]) {
      await send(adversary.setMode(mode));
      await pay(mode, PAY, ZeroAddress, true);
      assert.equal(await mining.participated(0, addresses[mode]), true);
      assert.equal(await mining.pendingBNB(), PAY * BigInt(mode));
      assert.deepEqual(Array.from(await pair.getReserves()).slice(0, 2), reserves);
      assert.equal(await token.balanceOf(await mining.getAddress()), 0n);
      assert.equal(await pair.balanceOf(SINK), 0n);
      await accounting();
    }
    await send(adversary.setMode(0));
    await send(mining.processLiquidity({ gasLimit: 1_100_000 }));
    assert.ok(await pair.balanceOf(SINK) > 0n);
    await accounting();
    await send(adversary.setMode(4));
    const spentBeforeReentry = await mining.totalLiquidityBNBSpent();
    await pay(4, PAY, ZeroAddress, true);
    assert.ok(await mining.totalLiquidityBNBSpent() > spentBeforeReentry);
    assert.equal(await mining.participants(0), 4n);
    assert.equal(await mining.participated(0, await adversary.getAddress()), false);
    await accounting();
  } finally { await attachMining(original); }
});

test('pool-reserve cap and low-depth skip stay below the absolute maximum', async () => {
  await startMining(); await send(mining.openTrading());
  const lp = await pair.balanceOf(addresses[0]);
  await send(pair.approve(await router.getAddress(), lp));
  await send(router.removeLiquidityETH(await token.getAddress(), lp / 2n, 0, 0, addresses[0], (await now()) + 600));
  await warm();
  const [reserve] = await oracle.reserves();
  await pay(1, E('0.02'), ZeroAddress, true);
  const used = await mining.totalLiquidityBNBSpent();
  assert.ok(used > 0n && used <= reserve / 100n && used < E('0.01'));
  await accounting();
  const remainingLP = await pair.balanceOf(addresses[0]);
  await send(router.removeLiquidityETH(await token.getAddress(), remainingLP * 95n / 100n, 0, 0, addresses[0], (await now()) + 600));
  assert.ok((await oracle.reserves())[0] / 100n < PAY);
  await send(mining.processLiquidity({ gasLimit: 1_100_000 }));
  assert.equal(await mining.totalLiquidityBNBSpent(), used);
  await accounting();
});

test('forced native donations and zero-value calls never create shares', async () => {
  const address = await mining.getAddress();
  await rpc('hardhat_setBalance', [address, `0x${E('0.003').toString(16)}`]);
  await send(mining.syncDonations());
  assert.equal(await mining.pendingBNB(), E('0.003'));
  assert.equal(await mining.totalParticipations(), 0n);
  await reject(pay(1, 0n));
  await startMining(); await pay(1, 0n);
  assert.equal(await mining.totalParticipations(), 0n);
  await accounting();
});

test('100-address whitelist and 100-day claim boundaries; paginated exact statistics', async t => {
  const list = addresses.slice(1, 101);
  const allowReceipt = await send(mining.setMiningWhitelist(list, true));
  await reject(mining.setMiningWhitelist(addresses.slice(1, 102), true));
  await reject(mining.setMiningWhitelist([ZeroAddress], true));
  await reject(mining.connect(signers[1]).setEarlyBuyers([addresses[1]], true));
  assert.equal(await mining.miningWhitelist(addresses[100]), true);
  await startMining();
  for (let d = 0; d < 100; d++) {
    if (d) await jump(start + d * DAY);
    await pay(1);
  }
  assert.deepEqual(Array.from(await mining.accountRewards(addresses[1], 0, 200)), [E('10000'), E('300000'), E('690000'), 0n]);
  await jump(start + 130 * DAY);
  const days = Array.from({ length: 100 }, (_, i) => i);
  await reject(mining.connect(signers[1]).claim([...days, 100]));
  const claimReceipt = await send(mining.connect(signers[1]).claim(days));
  assert.equal(await token.balanceOf(addresses[1]), E('1000000'));
  assert.deepEqual(Array.from(await mining.accountRewards(addresses[1], 0, 50)), [0n, 0n, 0n, E('500000')]);
  assert.deepEqual(Array.from(await mining.accountRewards(addresses[1], 50, 50)), [0n, 0n, 0n, E('500000')]);
  assert.deepEqual(Array.from(await mining.accountRewards(addresses[1], 100, 50)), [0n, 0n, 0n, 0n]);
  assert.deepEqual(Array.from(await mining.rewardBudgetBounds()), [0n, 0n]);
  t.diagnostic(`100-address whitelist: ${allowReceipt.gasUsed} gas; 100-day claim: ${claimReceipt.gasUsed} gas`);
  assert.ok(allowReceipt.gasUsed < 4_000_000n);
  assert.ok(claimReceipt.gasUsed < 6_000_000n);
});

test('pre-start referral and first-day bind-and-pay both process safely; accounting survives multiple batches', async () => {
  await send(mining.connect(signers[3]).bindReferrer(addresses[1]));
  await startMining(); await warm();
  await pay(2, E('0.03'), addresses[1], true);
  assert.ok(await pair.balanceOf(SINK) > 0n);
  await pay(3); await pay(1);
  assert.equal(await mining.totalWeight(0), 320n);
  await send(mining.openTrading());
  await send(token.transfer(await mining.getAddress(), E('25')));
  for (let i = 0; i < 4; i++) {
    await warm();
    await send(mining.processLiquidity({ gasLimit: 1_100_000 }));
    await accounting();
  }
  assert.equal(await mining.pendingBNB(), 0n);
  assert.ok(await mining.liquidityBNB() < PAY);
  assert.equal(await mining.participants(0), 3n);
  assert.equal(await mining.totalClaimed(), 0n);
});
