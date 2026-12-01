import { BrowserProvider, getAddress, isAddress } from './vendor/ethers.min.js';
import { CONFIG } from './config.js';

// This preview deliberately exposes NO transaction, signature, approval or contract-write methods.
export const validateAddress = address => isAddress(address);
export const checksumAddress = address => getAddress(address);
const discovered = new Map();
if (typeof window !== 'undefined') {
  window.addEventListener('eip6963:announceProvider', event => {
    const detail = event.detail;
    if (detail?.provider?.request && detail?.info?.uuid) discovered.set(detail.info.uuid, detail);
  });
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}
export function availableWallets() {
  const wallets = [...discovered.values()].map(item => ({ name: item.info.name, provider: item.provider }));
  if (!wallets.length && window.ethereum?.request) wallets.push({ name: '浏览器钱包', provider: window.ethereum });
  return wallets;
}
export async function connectReadonly(provider) {
  const accounts = await provider.request({ method: 'eth_requestAccounts' });
  if (!accounts?.length) throw new Error('没有可用账户');
  const account = getAddress(accounts[0]);
  const chainHex = await provider.request({ method: 'eth_chainId' });
  const browserProvider = new BrowserProvider(provider);
  let balance = null;
  if (Number(BigInt(chainHex)) === CONFIG.chainId) {
    balance = BigInt(await provider.request({ method: 'eth_getBalance', params: [account, 'latest'] }));
  }
  return { account, chainId: Number(BigInt(chainHex)), balance, provider, browserProvider };
}
