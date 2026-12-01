import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../frontend/config.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(CONFIG.mode!=='preview'||CONFIG.transactionsEnabled||CONFIG.tokenAddress||CONFIG.miningAddress||CONFIG.pairAddress)throw new Error('GitHub Pages 构建仅允许无收款、无已接入合约的前端预览。');
// Only replace this generated output directory, after checking its resolved target.
const output=path.resolve(root,'dist');
if(path.dirname(output)!==root||path.basename(output)!=='dist')throw new Error('Unexpected build output path');
fs.rmSync(output,{recursive:true,force:true});
fs.mkdirSync(output,{recursive:true});
fs.cpSync(path.join(root,'frontend'),output,{recursive:true});
fs.writeFileSync(path.join(output,'.nojekyll'),'');
console.log('Preview built: dist/ (no transaction signing or funds collection)');
