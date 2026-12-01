// Public configuration only. Never put private keys or access tokens here.
export const CONFIG = Object.freeze({
  name: '財',
  symbol: '財',
  mode: 'preview',
  transactionsEnabled: false,
  chainId: 56,
  chainHex: '0x38',
  chainName: 'BNB Smart Chain',
  manager: '0x099a540C506690FfE570E9844741747B6B03D331',
  tokenAddress: null,
  miningAddress: null,
  pairAddress: null,
  explorer: 'https://bscscan.com',
  decimals: 18,
  participationWei: '1000000000000000',
  initialSupply: 2000000,
  initialDailyEmission: 10000,
  lockDays: 30,
  maxWhitelistBatch: 100
});
