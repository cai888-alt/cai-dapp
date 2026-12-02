import fs from 'node:fs';
import path from 'node:path';
import { keccak256 } from 'ethers';
import { BSC_NETWORKS, MANAGER } from '../config/bsc-networks.mjs';

const network = BSC_NETWORKS.testnet;
const verified = JSON.parse(fs.readFileSync('config/bsc-testnet-verified.json', 'utf8'));
if (network.chainId !== 97 || verified.chainId !== 97) throw new Error('Testnet build refuses other networks');
const names = ['CaiMining', 'CaiToken', 'CaiTwapOracle'];
const contracts = Object.fromEntries(names.map(name => {
  const { abi, bytecode, deployedBytecode, immutableReferences, compiler } = JSON.parse(fs.readFileSync(`artifacts/contracts/${name}.json`, 'utf8'));
  if (!immutableReferences) throw new Error('Recompile contracts including immutable references');
  return [name, { abi, bytecode, deployedBytecode, immutableReferences, compiler }];
}));
const directory = path.resolve('dist/testnet');
fs.mkdirSync(directory, { recursive: true });
fs.cpSync('testnet', directory, { recursive: true });
fs.mkdirSync(path.join(directory, 'vendor'), { recursive: true });
fs.copyFileSync('frontend/vendor/ethers.min.js', path.join(directory, 'vendor/ethers.min.js'));
fs.copyFileSync('frontend/vendor/ethers.LICENSE.md', path.join(directory, 'vendor/ethers.LICENSE.md'));
fs.writeFileSync(path.join(directory, 'bundle.json'), JSON.stringify({
  network, manager: MANAGER, dependencies: verified.dependencies, verifiedAtBlock: verified.blockNumber,
  buildId: keccak256(contracts.CaiMining.bytecode), contracts,
}));
fs.copyFileSync('artifacts/contracts/compiler-input.json', path.join(directory, 'compiler-input.json'));
console.log('Built isolated testnet-only wallet tool: dist/testnet/ (chain 97)');
