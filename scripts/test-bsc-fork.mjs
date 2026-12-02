import { spawnSync } from 'node:child_process';
const network = process.argv[2] ?? 'testnet';
if (!['testnet', 'mainnet'].includes(network)) throw new Error('Use testnet or mainnet');
const env = { ...process.env, CAI_FORK_NETWORK: network };
if (network === 'testnet' && !env.CAI_BSC_RPC) env.CAI_BSC_RPC = 'https://bsc-testnet-rpc.publicnode.com';
if (process.argv[3]) {
  if (!/^\d+$/.test(process.argv[3])) throw new Error('Block number must be an integer');
  env.CAI_FORK_BLOCK = process.argv[3];
}
// Network-sensitive scenarios. Large accounting stress cases also run against verified runtime fixtures.
const pattern = 'initial issuance|future Beijing|calendar halves|early buys|real V2|oracle warm|spot/TWAP|outer out-of-gas|add failure|pool-reserve cap';
const result = spawnSync(process.execPath, ['--test', '--test-timeout=120000', `--test-name-pattern=${pattern}`, 'tests/contracts.test.mjs'], { env, stdio: 'inherit', windowsHide: true, timeout: 360_000 });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
