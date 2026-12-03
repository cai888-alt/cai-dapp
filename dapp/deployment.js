import { Contract, JsonRpcProvider, FetchRequest, getAddress } from './vendor/ethers.min.js';
import { requireMatchingRuntime } from '../safety.js';

// Only the separately built fast page accepts an address from its URL.
// A link never supplies ABI, code, router, RPC or timing settings.
export async function resolveDeployment(bundle, manifest) {
  if (bundle.profile?.kind !== 'accelerated-testnet') return manifest;
  let saved, lastViewed;
  try { saved = JSON.parse(localStorage.getItem(bundle.profile.storageKey) || '{}'); lastViewed = localStorage.getItem('cai-fast-dapp-address-v1'); } catch { saved = {}; }
  const candidate = new URL(location.href).searchParams.get('mining') || lastViewed || saved.mining;
  if (!candidate) throw new Error('请先在加速测试管理页部署，再使用“打开财神加速 DApp”链接。');
  const address = getAddress(candidate);
  let lastError;
  for (const url of manifest.rpcUrls) {
    const request = new FetchRequest(url); request.timeout = 12000;
    const provider = new JsonRpcProvider(request, 97, { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
    try {
      if (BigInt(await provider.send('eth_chainId', [])) !== 97n) throw new Error('读取节点不在测试网。');
      requireMatchingRuntime(await provider.getCode(address), bundle.contracts.CaiMining);
      const mining = new Contract(address, bundle.contracts.CaiMining.abi, provider);
      const [token, pair, oracle, owner, holder, marker, period, lock] = await Promise.all([mining.token(), mining.pair(), mining.oracle(), mining.owner(), mining.initialLPHolder(), mining.FAST_TEST(), mining.DAY(), mining.LOCK_DAYS()]);
      if (owner !== bundle.manager || holder !== bundle.manager || !marker || period !== 60n || lock !== 30n) throw new Error('这不是本项目的加速测试合约。');
      return { ...manifest, mining: address, token, pair, oracle };
    } catch (error) { lastError = error; } finally { provider.destroy(); }
  }
  throw lastError;
}
