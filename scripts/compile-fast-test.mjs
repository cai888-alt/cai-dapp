import fs from 'node:fs';
import crypto from 'node:crypto';
import solc from 'solc';
import { acceleratedSource, FAST_PROFILE } from '../config/fast-test.mjs';

const original = fs.readFileSync('contracts/CaiMining.sol', 'utf8');
const productionBytes = fs.readFileSync('artifacts/contracts/CaiMining.json');
const input = JSON.parse(fs.readFileSync('artifacts/contracts/compiler-input.json', 'utf8'));
if (input.sources['contracts/CaiMining.sol'].content !== original) throw new Error('Recompile the production artifacts first');
for (const [name, entry] of Object.entries(input.sources)) {
  if (name.startsWith('contracts/') && entry.content !== fs.readFileSync(name, 'utf8')) throw new Error(`Stale production source: ${name}`);
}
input.sources['contracts/CaiMining.sol'].content = acceleratedSource(original);
const result = JSON.parse(solc.compile(JSON.stringify(input)));
for (const error of result.errors ?? []) console.error(error.formattedMessage);
if (result.errors?.some(error => error.severity === 'error')) throw new Error('Fast-test compilation failed');
fs.mkdirSync('artifacts/fast', { recursive: true });
fs.writeFileSync('artifacts/fast/compiler-input.json', JSON.stringify(input, null, 2));
for (const [source, names] of Object.entries(result.contracts)) for (const [name, compiled] of Object.entries(names)) {
  if (!['CaiMiningFast', 'CaiToken', 'CaiTwapOracle'].includes(name)) continue;
  const evm = compiled.evm;
  if (evm.deployedBytecode.object.length / 2 > 24576 || evm.bytecode.object.length / 2 > 49152) throw new Error('Fast-test bytecode exceeds EVM limits');
  fs.writeFileSync(`artifacts/fast/${name}.json`, JSON.stringify({ contractName: name, sourceName: source, compiler: solc.version(), abi: compiled.abi, bytecode: '0x' + evm.bytecode.object, deployedBytecode: '0x' + evm.deployedBytecode.object, immutableReferences: evm.deployedBytecode.immutableReferences, storageLayout: compiled.storageLayout }, null, 2));
}
if (!fs.readFileSync('artifacts/contracts/CaiMining.json').equals(productionBytes) || fs.readFileSync('contracts/CaiMining.sol', 'utf8') !== original) throw new Error('Production files must remain unchanged');
const report = { profile: FAST_PROFILE, compiler: solc.version(), productionSourceSHA256: crypto.createHash('sha256').update(original).digest('hex'), productionArtifactSHA256: crypto.createHash('sha256').update(productionBytes).digest('hex'), changes: ['Contract name and FAST_TEST marker', 'DAY = 60 seconds; LOCK_DAYS remains 30', 'Constructor rejects every chain except 97'], productionFilesUnchanged: true };
fs.writeFileSync('artifacts/fast/derivation.json', JSON.stringify(report, null, 2));
console.log('Compiled CaiMiningFast separately: 60-second periods, 30-period lock, constructor restricted to chain 97.');
