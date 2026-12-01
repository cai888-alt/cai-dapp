import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const require=createRequire(import.meta.url);
const JSZip=require(process.env.JSZIP_MODULE||'jszip');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const artifacts=path.join(root,'artifacts');
fs.mkdirSync(artifacts,{recursive:true});
function addDirectory(zip,source,prefix){
  for(const item of fs.readdirSync(source,{withFileTypes:true})){
    const sourcePath=path.join(source,item.name),zipPath=prefix+item.name;
    if(item.isDirectory())addDirectory(zip,sourcePath,zipPath+'/');
    else if(item.isFile())zip.file(zipPath,fs.readFileSync(sourcePath));
  }
}
async function save(zip,name){
  const bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:9}});
  fs.writeFileSync(path.join(artifacts,name),bytes);
  return {file:name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}
const source=new JSZip();
for(const dir of ['frontend','scripts','tests','.github'])addDirectory(source,path.join(root,dir),'cai-dapp/'+dir+'/');
for(const file of ['package.json','.gitignore','README.md','SPEC.md','INTEGRATION.md','ASSETS.md'])source.file('cai-dapp/'+file,fs.readFileSync(path.join(root,file)));
const site=new JSZip();
addDirectory(site,path.join(root,'dist'),'');
const results=[];
results.push(await save(source,'cai-dapp-source.zip'));
results.push(await save(site,'cai-dapp-static-preview.zip'));
fs.writeFileSync(path.join(artifacts,'packages.json'),JSON.stringify(results,null,2));
console.log(JSON.stringify(results,null,2));
