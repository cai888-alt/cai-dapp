export const TESTNET_CHAIN_ID = 97;
export const TESTNET_CHAIN_HEX = '0x61';

export async function requireTestnet(injected) {
  const chain = await injected.request({ method: 'eth_chainId' });
  if (BigInt(chain) !== 97n) throw new Error('请先切换到 BSC 测试网（97），当前网络禁止发送交易。');
}

export function normalizedRuntime(code, immutableReferences = {}) {
  if (!/^0x(?:[0-9a-fA-F]{2})+$/.test(code)) throw new Error('合约代码为空或无效。');
  let hex = code.slice(2).toLowerCase();
  for (const locations of Object.values(immutableReferences)) for (const { start, length } of locations) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length < 1 || (start + length) * 2 > hex.length) throw new Error('无效的编译校验数据。');
    hex = hex.slice(0, start * 2) + '0'.repeat(length * 2) + hex.slice((start + length) * 2);
  }
  return `0x${hex}`;
}

export function requireMatchingRuntime(actual, artifact) {
  if (actual.length !== artifact.deployedBytecode.length) throw new Error('链上代码与本次测试版本不一致，已停止操作。');
  if (normalizedRuntime(actual, artifact.immutableReferences) !== normalizedRuntime(artifact.deployedBytecode, artifact.immutableReferences)) throw new Error('链上代码与本次测试版本不一致，已停止操作。');
}

export function nextBeijingMidnight(timestamp) {
  return Math.floor((timestamp + 28800) / 86400 + 1) * 86400 - 28800;
}

export function parseStart(value, chainTimestamp) {
  if (!/^\d{4}-\d{2}-\d{2}T00:00$/.test(value)) throw new Error('请选择北京时间 00:00。');
  const timestamp = Date.parse(`${value}:00+08:00`) / 1000;
  if (!Number.isSafeInteger(timestamp) || timestamp <= chainTimestamp || (timestamp + 28800) % 86400 !== 0) throw new Error('启动时间必须是未来的北京时间 00:00。');
  return timestamp;
}
