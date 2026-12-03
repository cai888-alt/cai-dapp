// Build-time test profile. This is never a production deployment option.
export const FAST_PROFILE = Object.freeze({ kind: 'accelerated-testnet', chainId: 97, periodSeconds: 60, lockPeriods: 30, storageKey: 'cai-fast-testnet-deployment-v1' });

export function acceleratedSource(source) {
  const replacements = [
    ['contract CaiMining is CaiLiquidity {', 'contract CaiMiningFast is CaiLiquidity {\n    bool public constant FAST_TEST = true;\n    error FastTestOnly();'],
    ['uint256 public constant DAY = 1 days;', 'uint256 public constant DAY = 60 seconds;'],
    ['CaiLiquidity(manager, reserveWallet, lpHolder, routerAddress) {}', 'CaiLiquidity(manager, reserveWallet, lpHolder, routerAddress) {\n        if (block.chainid != 97) revert FastTestOnly();\n    }'],
  ];
  let result = source;
  for (const [before, after] of replacements) {
    if (result.split(before).length !== 2) throw new Error('Production source changed; review the fast-test derivation before building');
    result = result.replace(before, after);
  }
  return result;
}
