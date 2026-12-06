export const CHAIN_ID = 56;
export const CHAIN_HEX = '0x38';
export const MANAGER = '0x099a540C506690FfE570E9844741747B6B03D331';
export const ROUTER = '0x10ED43C718714eb63d5aA57B78B54704E256024E';
export const FACTORY = '0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73';
export const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
export const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();

export async function requireMainnet(wallet) {
  if (BigInt(await wallet.request({ method: 'eth_chainId' })) !== 56n) throw new Error('请切换到 BSC 主网（56）；当前网络禁止部署正式合约。');
}
export function requireBundle(bundle, hash) {
  const n = bundle.network;
  if (bundle.profile !== 'mainnet-deployment-only' || n.chainId !== CHAIN_ID ||
      !same(bundle.manager, MANAGER) || !same(n.router, ROUTER) || !same(n.factory, FACTORY) || !same(n.wrappedNative, WBNB) ||
      n.explorer !== 'https://bscscan.com' || bundle.buildId !== hash(bundle.contracts.CaiMining.bytecode) ||
      bundle.buildId !== bundle.release.creationCodeHash || bundle.contracts.CaiMining.abi.some(item => item.name === 'FAST_TEST')) {
    throw new Error('正式版部署配置或代码版本不匹配，已停止。');
  }
  if (bundle.dependencies.length !== 3 || [ROUTER, FACTORY, WBNB].some(address => !bundle.dependencies.some(item => same(item.address, address)))) throw new Error('主网依赖配置不完整。');
}
export function requireDeploymentTransaction(tx, expectedData) {
  if (BigInt(tx.chainId) !== 56n || !same(tx.from, MANAGER) || tx.to != null || BigInt(tx.value ?? 0) !== 0n ||
      typeof tx.data !== 'string' || tx.data.toLowerCase() !== expectedData.toLowerCase()) {
    throw new Error('交易必须是指定管理钱包在主网发起的正式版部署，转账金额必须为 0 BNB。');
  }
}
export function requireMatchingRuntime(actual, artifact) {
  const normalize = code => {
    if (!/^0x(?:[\da-fA-F]{2})+$/.test(code)) throw new Error('没有找到合约代码。');
    let hex = code.slice(2).toLowerCase();
    for (const locations of Object.values(artifact.immutableReferences)) for (const { start, length } of locations) {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length < 1 || (start + length) * 2 > hex.length) throw new Error('无效的编译校验数据。');
      hex = hex.slice(0, start * 2) + '0'.repeat(length * 2) + hex.slice((start + length) * 2);
    }
    return hex;
  };
  if (actual.length !== artifact.deployedBytecode.length || normalize(actual) !== normalize(artifact.deployedBytecode)) throw new Error('链上代码与本次正式版不一致，已停止。');
}
