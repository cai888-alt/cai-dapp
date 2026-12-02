// Address sources are recorded in contracts/TESTNET.md; verify code and router getters before use.
export const MANAGER = '0x099a540C506690FfE570E9844741747B6B03D331';
export const BSC_NETWORKS = Object.freeze({
  testnet: Object.freeze({
    chainId: 97, name: 'BNB Smart Chain Testnet', symbol: 'tBNB',
    rpcUrl: 'https://bsc-testnet-dataseed.bnbchain.org',
    explorer: 'https://testnet.bscscan.com',
    router: '0x9Ac64Cc6e4415144C455BD8E4837Fea55603e5c3',
    factory: '0xB7926C0430Afb07AA7DEfDE6DA862aE0Bde767bc',
    wrappedNative: '0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd',
  }),
  mainnet: Object.freeze({
    chainId: 56, name: 'BNB Smart Chain', symbol: 'BNB',
    rpcUrl: 'https://bsc-dataseed.bnbchain.org', explorer: 'https://bscscan.com',
    router: '0x10ED43C718714eb63d5aA57B78B54704E256024E',
    factory: '0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73',
    wrappedNative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
  }),
});
