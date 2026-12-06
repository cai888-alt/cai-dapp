import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ContractFactory, keccak256 } from 'ethers';
import { BSC_NETWORKS, MANAGER } from '../config/bsc-networks.mjs';
import { requireBundle } from '../mainnet/safety.js';

const release = JSON.parse(fs.readFileSync('config/mainnet-release.json', 'utf8'));
const inputText = fs.readFileSync('artifacts/contracts/compiler-input.json', 'utf8');
const input = JSON.parse(inputText);
if (createHash('sha256').update(inputText).digest('hex') !== release.compilerInputSha256) throw new Error('Compiler input differs from the reviewed mainnet candidate');
for (const [name, { content }] of Object.entries(input.sources)) {
  if (fs.readFileSync(name.startsWith('contracts/') ? name : `node_modules/${name}`, 'utf8') !== content) throw new Error(`Recompile changed source: ${name}`);
}
const contracts = Object.fromEntries(['CaiMining', 'CaiToken', 'CaiTwapOracle'].map(name => {
  const artifact = JSON.parse(fs.readFileSync(`artifacts/contracts/${name}.json`, 'utf8'));
  if (artifact.compiler !== release.compiler || !artifact.immutableReferences) throw new Error('Unexpected compiler or missing immutable references');
  return [name, artifact];
}));
const bundle = { profile: 'mainnet-deployment-only', network: BSC_NETWORKS.mainnet, manager: MANAGER,
  dependencies: release.dependencies, release, contracts, buildId: keccak256(contracts.CaiMining.bytecode) };
requireBundle(bundle, keccak256);
const deployment = await new ContractFactory(contracts.CaiMining.abi, contracts.CaiMining.bytecode)
  .getDeployTransaction(MANAGER, MANAGER, MANAGER, BSC_NETWORKS.mainnet.router);
if (keccak256(deployment.data) !== release.deploymentDataHash) throw new Error('Unexpected mainnet constructor arguments');
const directory = path.resolve('dist/mainnet');
fs.mkdirSync(directory, { recursive: true });
fs.cpSync('mainnet', directory, { recursive: true });
fs.copyFileSync('testnet/styles.css', path.join(directory, 'base.css'));
fs.mkdirSync(path.join(directory, 'vendor'), { recursive: true });
for (const name of ['ethers.min.js', 'ethers.LICENSE.md']) fs.copyFileSync(`frontend/vendor/${name}`, path.join(directory, 'vendor', name));
fs.writeFileSync(path.join(directory, 'bundle.json'), JSON.stringify(bundle));
fs.copyFileSync('config/mainnet-release.json', path.join(directory, 'release.json'));
fs.copyFileSync('artifacts/contracts/compiler-input.json', path.join(directory, 'compiler-input.json'));
console.log('Built mainnet contract-deployment tool: dist/mainnet/ (chain 56, zero-value creation only)');
