import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../frontend/config.js';
import { isAddress } from '../frontend/vendor/ethers.min.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../frontend');
const failures=[];
if(CONFIG.mode!=='preview'||CONFIG.transactionsEnabled)failures.push('Preview mode must remain enabled');
if(!isAddress(CONFIG.manager))failures.push('Manager address checksum is invalid');
for(const name of ['gongxi-gentle-v1.wav','incense-garden.wav','laicai-bright-v1.wav']){
  const target=path.join(root,'assets','audio',name);
  if(!fs.existsSync(target)){failures.push('Missing sound: '+name);continue;}
  const bytes=fs.readFileSync(target);
  if(bytes.length<1000||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WAVE')failures.push('Invalid or empty WAV: '+name);
}
const files=[];function walk(dir){for(const item of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,item.name);if(item.isDirectory())walk(p);else files.push(p);}}walk(root);
for(const file of files){if(file.includes(path.sep+'vendor'+path.sep))continue;const ext=path.extname(file);if(!['.js','.html','.css'].includes(ext))continue;const text=fs.readFileSync(file,'utf8');if(/eth_sendTransaction|eth_signTypedData|personal_sign|wallet_sendCalls|\.getSigner\s*\(/.test(text))failures.push('Unexpected signing method in '+path.relative(root,file));if(ext==='.html'){for(const match of text.matchAll(/(?:src|href)="([^"#]+)"/g)){const ref=match[1].split('#')[0].split('?')[0];if(/^(https?:|data:|mailto:)/.test(ref))continue;let target=path.resolve(path.dirname(file),ref);if(ref.endsWith('/'))target=path.join(target,'index.html');if(!fs.existsSync(target))failures.push('Missing asset: '+path.relative(root,file)+' -> '+ref);}}}
if(failures.length){console.error(failures.join('\n'));process.exit(1);}console.log(`Checked ${files.length} frontend files; local assets, manager address and no-write boundary valid.`);
