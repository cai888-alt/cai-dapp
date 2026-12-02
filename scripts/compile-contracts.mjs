import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import solc from 'solc';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function sourcesIn(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? sourcesIn(full) : full.endsWith('.sol') ? [full] : [];
  });
}
const sources = Object.fromEntries(sourcesIn(path.join(root, 'contracts')).map(full => [
  path.relative(root, full).replaceAll('\\', '/'), { content: fs.readFileSync(full, 'utf8') },
]));
const input = {
  language: 'Solidity', sources,
  settings: {
    optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: 'shanghai',
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'evm.deployedBytecode.immutableReferences', 'storageLayout'] } },
  },
};
const output = JSON.parse(solc.compile(JSON.stringify(input), { import: source => {
  const full = path.resolve(root, 'node_modules', source);
  if (!full.startsWith(path.join(root, 'node_modules') + path.sep)) return { error: 'Invalid import' };
  try {
    const contents = fs.readFileSync(full, 'utf8');
    input.sources[source] = { content: contents };
    return { contents };
  }
  catch { return { error: `Missing dependency: ${source}` }; }
} }));
for (const message of output.errors ?? []) console.error(message.formattedMessage);
if (output.errors?.some(message => message.severity === 'error')) process.exit(1);
const destination = path.join(root, 'artifacts', 'contracts');
fs.mkdirSync(destination, { recursive: true });
fs.writeFileSync(path.join(destination, 'compiler-input.json'), JSON.stringify(input, null, 2));
for (const [sourceName, contracts] of Object.entries(output.contracts)) {
  if (!sourceName.startsWith('contracts/')) continue;
  for (const [contractName, artifact] of Object.entries(contracts)) {
    const runtimeBytes = artifact.evm.deployedBytecode.object.length / 2;
    const initBytes = artifact.evm.bytecode.object.length / 2;
    if (runtimeBytes > 24576 || initBytes > 49152) throw new Error(`${contractName}: EVM bytecode size exceeded`);
    fs.writeFileSync(path.join(destination, `${contractName}.json`), JSON.stringify({
      contractName, sourceName, compiler: solc.version(), abi: artifact.abi,
      bytecode: `0x${artifact.evm.bytecode.object}`,
      deployedBytecode: `0x${artifact.evm.deployedBytecode.object}`,
      immutableReferences: artifact.evm.deployedBytecode.immutableReferences,
      storageLayout: artifact.storageLayout,
    }, null, 2));
    if (runtimeBytes) console.log(`${contractName}: runtime ${runtimeBytes} bytes; init ${initBytes} bytes`);
  }
}
