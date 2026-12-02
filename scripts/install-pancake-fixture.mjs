import fs from 'node:fs';
import { Interface, keccak256, zeroPadValue } from 'ethers';
import { BSC_NETWORKS } from '../config/bsc-networks.mjs';

// Deterministic integration fixture, not a complete fork. Local-only EDR RPC mutations.
export async function installPancakeFixture(connection, name) {
  if (connection.networkConfig.type !== 'edr-simulated' || connection.networkConfig.forking) throw new Error('Fixture requires a fresh local simulated chain');
  const network = BSC_NETWORKS[name];
  if (!network) throw new Error('Unknown fixture network');
  const fixture = JSON.parse(fs.readFileSync(`artifacts/bsc/${name}-runtime-fixture.json`, 'utf8'));
  if (fixture.chainId !== network.chainId || fixture.router !== network.router || fixture.factory !== network.factory) throw new Error('Fixture network mismatch');
  for (const item of fixture.contracts) {
    if (keccak256(item.code) !== item.codeHash) throw new Error('Fixture bytecode hash mismatch');
    await connection.provider.request({ method: 'hardhat_setCode', params: [item.address, item.code] });
  }
  for (const [slot, value] of [[0, fixture.feeTo], [1, fixture.feeToSetter]]) {
    await connection.provider.request({ method: 'hardhat_setStorageAt', params: [network.factory, `0x${slot.toString(16)}`, zeroPadValue(value, 32)] });
  }
  const factory = new Interface(['function feeTo() view returns(address)', 'function feeToSetter() view returns(address)']);
  for (const method of ['feeTo', 'feeToSetter']) {
    const value = await connection.provider.request({ method: 'eth_call', params: [{ to: network.factory, data: factory.encodeFunctionData(method) }, 'latest'] });
    if (factory.decodeFunctionResult(method, value)[0] !== fixture[method]) throw new Error('Factory fee storage differs from expected layout');
  }
  return network;
}
