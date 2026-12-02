import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Interface, formatEther, keccak256, getAddress } from 'ethers';
import { BSC_NETWORKS, MANAGER } from '../config/bsc-networks.mjs';

const allowedMethods = new Set(['eth_chainId', 'eth_blockNumber', 'eth_getBlockByNumber', 'eth_getBalance', 'eth_getCode', 'eth_call', 'eth_gasPrice']);
export function readonlyRPC(url) {
  let id = 0;
  return async (method, params = []) => {
    if (!allowedMethods.has(method)) throw new Error(`Read-only RPC: rejected ${method}`);
    const response = await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }), signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`RPC HTTP ${response.status}`);
    const result = await response.json();
    if (result.error) throw new Error(`${method}: ${result.error.message}`);
    if (result.result === undefined) throw new Error(`Missing ${method} result`);
    return result.result;
  };
}

export async function preflight(networkName = 'testnet', rpcUrl, blockNumber) {
  const network = BSC_NETWORKS[networkName];
  if (!network) throw new Error('Unknown BSC network');
  const rpc = readonlyRPC(rpcUrl ?? network.rpcUrl);
  if (Number(await rpc('eth_chainId')) !== network.chainId) throw new Error('Unexpected chain ID');
  const block = await rpc('eth_getBlockByNumber', [blockNumber ? `0x${BigInt(blockNumber).toString(16)}` : 'latest', false]);
  const tag = block.number;
  const iface = new Interface(['function factory() view returns(address)', 'function WETH() view returns(address)']);
  const [factory, wrappedNative] = await Promise.all(['factory', 'WETH'].map(async name => {
    const data = await rpc('eth_call', [{ to: network.router, data: iface.encodeFunctionData(name) }, tag]);
    return getAddress(iface.decodeFunctionResult(name, data)[0]);
  }));
  if (factory !== getAddress(network.factory) || wrappedNative !== getAddress(network.wrappedNative)) throw new Error('Router dependency mismatch');
  const dependencies = await Promise.all([network.router, factory, wrappedNative].map(async address => {
    const code = await rpc('eth_getCode', [address, tag]);
    if (code === '0x') throw new Error(`No contract at ${address}`);
    return { address, codeHash: keccak256(code), codeBytes: (code.length - 2) / 2 };
  }));
  const [balance, gasPrice] = await Promise.all([
    rpc('eth_getBalance', [MANAGER, tag]), rpc('eth_gasPrice'),
  ]);
  return {
    checkedAt: new Date().toISOString(), network: networkName, chainId: network.chainId,
    rpcUrl: rpcUrl ?? network.rpcUrl, blockNumber: Number(tag), blockHash: block.hash,
    blockTimestamp: Number(block.timestamp), manager: MANAGER,
    managerBalanceWei: BigInt(balance).toString(), managerBalance: formatEther(balance),
    gasPriceWei: BigInt(gasPrice).toString(), router: network.router, factory, wrappedNative, dependencies,
    publicTransactionsSent: 0,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const network = process.argv[2] ?? 'testnet';
  const result = await preflight(network, process.env.CAI_BSC_RPC);
  fs.mkdirSync('artifacts/bsc', { recursive: true });
  fs.writeFileSync(`artifacts/bsc/${network}-preflight.json`, JSON.stringify(result, null, 2));
  if (process.argv.includes('--runtime-fixture')) {
    const rpc = readonlyRPC(result.rpcUrl), tag = `0x${result.blockNumber.toString(16)}`;
    const contracts = await Promise.all(result.dependencies.map(async item => {
      const code = await rpc('eth_getCode', [item.address, tag]);
      if (keccak256(code) !== item.codeHash) throw new Error('Runtime changed during fixture capture');
      return { ...item, code };
    }));
    const factory = new Interface(['function feeTo() view returns(address)', 'function feeToSetter() view returns(address)']);
    const [feeTo, feeToSetter] = await Promise.all(['feeTo', 'feeToSetter'].map(async method => factory.decodeFunctionResult(method, await rpc('eth_call', [{ to: result.factory, data: factory.encodeFunctionData(method) }, tag]))[0]));
    fs.writeFileSync(`artifacts/bsc/${network}-runtime-fixture.json`, JSON.stringify({ ...result, contracts, feeTo, feeToSetter }, null, 2));
    console.log('Captured verified runtime code for isolated local tests; this fixture is not a full chain fork.');
  }
  console.log(JSON.stringify(result, null, 2));
}
