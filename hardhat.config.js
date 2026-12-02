export default {
  networks: {
    localtest: {
      type: 'edr-simulated',
      chainType: 'l1',
      chainId: 31337,
      hardfork: 'shanghai',
      allowUnlimitedContractSize: false,
      accounts: { count: 120 },
    },
  },
};
