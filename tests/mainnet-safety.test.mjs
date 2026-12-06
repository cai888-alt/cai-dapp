import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { keccak256, ContractFactory } from 'ethers';
import { BSC_NETWORKS } from '../config/bsc-networks.mjs';
import { MANAGER, requireMainnet, requireBundle, requireDeploymentTransaction, requireMatchingRuntime } from '../mainnet/safety.js';

const artifact = JSON.parse(fs.readFileSync('artifacts/contracts/CaiMining.json', 'utf8'));
const release = JSON.parse(fs.readFileSync('config/mainnet-release.json', 'utf8'));
const bundle = { profile: 'mainnet-deployment-only', network: BSC_NETWORKS.mainnet, manager: MANAGER,
  release, dependencies: release.dependencies, contracts: { CaiMining: artifact }, buildId: keccak256(artifact.bytecode) };
const data = (await new ContractFactory(artifact.abi, artifact.bytecode).getDeployTransaction(MANAGER, MANAGER, MANAGER, BSC_NETWORKS.mainnet.router)).data;
const tx = { from: MANAGER, chainId: '0x38', value: '0x0', data };

test('mainnet wallet gate accepts 56 and rejects testnet and arbitrary networks', async () => {
  for (const chain of ['0x61', '0x1', '0x7a69']) await assert.rejects(requireMainnet({ request: async () => chain }));
  await requireMainnet({ request: async () => '0x38' });
});
test('candidate matches the pinned creation bytecode and exact constructor data', () => {
  requireBundle(bundle, keccak256); requireDeploymentTransaction(tx, data);
  assert.equal(keccak256(data), release.deploymentDataHash);
});
test('testnet, accelerated and swapped dependency bundles are refused', () => {
  for (const mutation of [b => b.network.chainId = 97, b => b.profile = 'accelerated-testnet',
    b => b.manager = BSC_NETWORKS.mainnet.router, b => b.network.router = BSC_NETWORKS.testnet.router,
    b => b.dependencies.pop(), b => b.contracts.CaiMining.abi.push({ name: 'FAST_TEST' }),
    b => b.contracts.CaiMining.bytecode += '00']) {
    const changed = structuredClone(bundle); mutation(changed); assert.throws(() => requireBundle(changed, keccak256));
  }
});
test('only zero-value contract creation by the fixed manager can reach signing', () => {
  for (const changed of [{ chainId: 97 }, { from: BSC_NETWORKS.mainnet.router }, { to: MANAGER }, { value: 1 }, { data: data + '00' }]) {
    assert.throws(() => requireDeploymentTransaction({ ...tx, ...changed }, data));
  }
});
test('runtime validation masks only declared immutable slots and rejects altered executable code', () => {
  requireMatchingRuntime(artifact.deployedBytecode, artifact);
  assert.throws(() => requireMatchingRuntime('0x', artifact));
  const altered = '0xff' + artifact.deployedBytecode.slice(4);
  assert.throws(() => requireMatchingRuntime(altered, artifact));
});
test('entry exposes deployment and recovery without pool, mining or trading sends', () => {
  const js = fs.readFileSync('mainnet/app.js', 'utf8');
  assert.equal((js.match(/method: 'eth_sendTransaction'/g) ?? []).length, 1);
  for (const text of ['initializePool(', 'openTrading(', 'participate(', 'personal_sign', 'eth_signTypedData']) assert.ok(!js.includes(text));
  assert.ok(js.includes('requireDeploymentTransaction(result.tx, deployData)'));
  assert.ok(js.includes('record.pending.hash = hash'));
});
