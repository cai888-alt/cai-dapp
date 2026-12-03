import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import hre from 'hardhat';
import { BrowserProvider, Contract, ContractFactory, ZeroAddress, parseEther } from 'ethers';
import { acceleratedSource } from '../config/fast-test.mjs';

const artifact = name => JSON.parse(fs.readFileSync(`artifacts/fast/${name}.json`, 'utf8'));
const standard = name => JSON.parse(fs.readFileSync(`artifacts/contracts/${name}.json`, 'utf8'));
const external = (pkg, name) => JSON.parse(fs.readFileSync(`node_modules/@uniswap/${pkg}/build/${name}.json`, 'utf8'));
const send = async promise => (await promise).wait();
async function setup(chainId) {
  const connection = await hre.network.create({ network: 'localtest', override: { chainId } });
  const provider = new BrowserProvider(connection.provider, undefined, { cacheTimeout: -1 }); provider.pollingInterval = 10;
  const signers = await Promise.all([0, 1, 2].map(i => provider.getSigner(i)));
  const addresses = await Promise.all(signers.map(s => s.getAddress()));
  const deploy = async (art, args = []) => { const contract = await new ContractFactory(art.abi, art.bytecode, signers[0]).deploy(...args); await contract.waitForDeployment(); return contract; };
  const factory = await deploy(external('v2-core', 'UniswapV2Factory'), [addresses[0]]), wrapped = await deploy(external('v2-periphery', 'WETH9'));
  const router = await deploy(external('v2-periphery', 'UniswapV2Router02'), [await factory.getAddress(), await wrapped.getAddress()]);
  return { connection, provider, signers, addresses, deploy, router };
}
let env, mining, token, snapshot, start;
const rpc = (method, params = []) => env.connection.provider.request({ method, params });
const jump = async seconds => { await rpc('evm_setNextBlockTimestamp', [seconds]); await rpc('evm_mine'); };
const pay = (i, referrer = ZeroAddress) => send(mining.connect(env.signers[i]).participate(referrer, { value: parseEther('0.001'), gasLimit: 1500000 }));
before(async () => {
  env = await setup(97);
  mining = await env.deploy(artifact('CaiMiningFast'), [...Array(3).fill(env.addresses[0]), await env.router.getAddress()]);
  token = new Contract(await mining.token(), artifact('CaiToken').abi, env.provider);
  await send(mining.initializePool({ value: parseEther('1') }));
  await send(mining.setMiningWhitelist(env.addresses, true));
  start = (Math.floor(Number((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp) / 60) + 3) * 60;
  snapshot = await rpc('evm_snapshot');
});
beforeEach(async () => { await rpc('evm_revert', [snapshot]); snapshot = await rpc('evm_snapshot'); });
after(async () => { env?.provider.destroy(); await env?.connection.close(); });

test('fast artifact is derived separately; production source and bytecode artifacts remain intact', () => {
  const source = fs.readFileSync('contracts/CaiMining.sol', 'utf8'), input = JSON.parse(fs.readFileSync('artifacts/fast/compiler-input.json', 'utf8'));
  const report = JSON.parse(fs.readFileSync('artifacts/fast/derivation.json', 'utf8'));
  assert.equal(input.sources['contracts/CaiMining.sol'].content, acceleratedSource(source));
  assert.equal(report.productionSourceSHA256, crypto.createHash('sha256').update(source).digest('hex'));
  assert.equal(report.productionArtifactSHA256, crypto.createHash('sha256').update(fs.readFileSync('artifacts/contracts/CaiMining.json')).digest('hex'));
  assert.notEqual(artifact('CaiMiningFast').bytecode, standard('CaiMining').bytecode);
  for (const name of ['CaiToken', 'CaiTwapOracle']) assert.equal(artifact(name).bytecode, standard(name).bytecode);
});
test('fast constructor refuses mainnet 56 even with valid local router dependencies', async () => {
  const mainnet = await setup(56);
  try { await assert.rejects(mainnet.deploy(artifact('CaiMiningFast'), [...Array(3).fill(mainnet.addresses[0]), await mainnet.router.getAddress()]), error => {
    for (const data of [error.data, error.info?.error?.data?.data, error.info?.error?.data]) {
      try { if (typeof data === 'string' && mining.interface.parseError(data)?.name === 'FastTestOnly') return true; } catch {}
    }
    return false;
  }); }
  finally { mainnet.provider.destroy(); await mainnet.connection.close(); }
});
test('normal and accelerated time constants cannot be confused', async () => {
  assert.equal(await mining.FAST_TEST(), true); assert.equal(await mining.DAY(), 60n); assert.equal(await mining.LOCK_DAYS(), 30n);
  const normal = await env.deploy(standard('CaiMining'), [...Array(3).fill(env.addresses[0]), await env.router.getAddress()]);
  assert.equal(await normal.DAY(), 86400n); assert.equal(await normal.LOCK_DAYS(), 30n);
  assert.equal(await token.totalSupply(), parseEther('2000000'));
});
test('start accepts future minute, rejects nonminute, repetition and unauthorized scheduling', async () => {
  await assert.rejects(mining.scheduleMining(start + 1));
  await assert.rejects(mining.connect(env.signers[1]).scheduleMining(start));
  await send(mining.scheduleMining(start)); await assert.rejects(mining.scheduleMining(start + 60));
  await assert.rejects(mining.participate(ZeroAddress, { value: parseEther('0.001') }));
  await jump(start); assert.equal(await mining.currentDay(), 0n); assert.equal(await mining.unlockAt(0), BigInt(start + 1860));
});
test('cycle boundary, referrals, floor rewards and the exact 30-minute unlock use real contract accounting', async () => {
  await send(mining.scheduleMining(start)); await jump(start);
  await pay(0, env.addresses[1]); await pay(1); await pay(2); await pay(2);
  assert.equal(await mining.participants(0), 3n); assert.equal(await mining.totalWeight(0), 310n);
  const reward = parseEther('10000') * 105n / 310n;
  assert.equal(await mining.rewardOf(env.addresses[0], 0), reward);
  await jump(start + 59); assert.equal(await mining.currentDay(), 0n);
  await jump(start + 60); assert.equal(await mining.currentDay(), 1n); await pay(0);
  const beforeSupply = await token.totalSupply();
  await jump(start + 1859); await assert.rejects(mining.claim.staticCall([0]));
  assert.equal((await mining.accountRewards(env.addresses[0], 0, 100))[2], 0n);
  await jump(start + 1860); assert.equal((await mining.accountRewards(env.addresses[0], 0, 100))[2], reward);
  await send(mining.claim([0])); assert.equal(await token.totalSupply() - beforeSupply, reward);
  await assert.rejects(mining.claim([0])); assert.equal(await mining.claimed(0, env.addresses[0]), true);
  assert.equal((await mining.accountRewards(env.addresses[0], 0, 100))[1], parseEther('10000'));
});
test('single and batch claims agree; empty cycles do not roll over; historical rewards survive accelerated halvings', async () => {
  await send(mining.scheduleMining(start)); await jump(start); await pay(0);
  await jump(start + 120); await pay(0);
  await jump(start + 1460 * 60); assert.equal(await mining.rewardBudget(1460), parseEther('625'));
  assert.equal(await mining.rewardOf(env.addresses[0], 0), parseEther('10000'));
  assert.equal(await mining.rewardOf(env.addresses[0], 1), 0n);
  assert.equal(await mining.rewardOf(env.addresses[0], 2), parseEther('10000'));
  const restore = await rpc('evm_snapshot'); await send(mining.claim([0, 2])); const batched = await token.balanceOf(env.addresses[0]);
  await rpc('evm_revert', [restore]); await send(mining.claim([2])); await send(mining.claim([0]));
  assert.equal(await token.balanceOf(env.addresses[0]), batched); assert.equal(await mining.totalClaimed(), parseEther('20000'));
  assert.deepEqual(Array.from(await mining.rewardBudgetBounds()), [0n, 0n]);
});
