import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { periodRemaining, periodExpired } from '../frontend/incense-clock.js';
const require = createRequire(import.meta.url), { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve('dist');
const server = http.createServer((req,res) => {
  const target = path.resolve(root, '.' + decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\/cai-dapp/,''));
  if (target !== root && !target.startsWith(root + path.sep)) {res.writeHead(403).end();return;}
  const file = fs.existsSync(target) && fs.statSync(target).isDirectory() ? path.join(target,'index.html') : target;
  if (!fs.existsSync(file)) {res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':({'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.wav':'audio/wav'})[path.extname(file)] || 'application/octet-stream'});fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const base = `http://127.0.0.1:${server.address().port}/cai-dapp/`;
const browser = await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const context = await browser.newContext({viewport:{width:390,height:844},locale:'zh-CN',timezoneId:'America/Los_Angeles'});
const page = await context.newPage(), errors = [], missing = new Set();
page.on('pageerror', error => errors.push(error.message));
async function scan() {
  const absent = await page.evaluate(async () => {
    const { translate } = await import('/cai-dapp/i18n.js');
    const results = [], walker = document.createTreeWalker(document.documentElement,NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node=walker.currentNode, text=node.data.trim();
      if (node.parentElement.closest('script,style,.language-control') || !/[\u4e00-\u9fff]/.test(text.replaceAll('財',''))) continue;
      if (translate(text,'en') === text) results.push(text);
    }
    for(const el of document.querySelectorAll('*')) {
      if(el.closest('.language-control'))continue;
      for(const attr of ['aria-label','title','placeholder','alt','content']) {
        const value=el.getAttribute(attr);
        if(value && /[\u4e00-\u9fff]/.test(value.replaceAll('財','')) && translate(value,'en')===value) results.push(value);
      }
    }
    return results;
  });
  absent.forEach(value => missing.add(value));
}
async function select(value) {await page.selectOption('#language-select',value);await page.waitForFunction(lang=>document.documentElement.lang===lang,value);}
const labels={'zh-CN':'连接钱包','zh-TW':'連接錢包',en:'Connect wallet',ja:'ウォレット接続',ko:'지갑 연결'};
try {
  await page.clock.install({time:new Date('2026-12-03T15:00:00Z')});
  await page.goto(base);await page.waitForSelector('#language-select');
  assert.equal(await page.locator('.smoke').first().evaluate(el=>getComputedStyle(el).display),'none');
  assert.equal(await page.locator('.incense-stick i').evaluate(el=>getComputedStyle(el).boxShadow),'none');
  for(const language of Object.keys(labels)) {
    await select(language);await page.waitForFunction(text=>document.querySelector('#wallet-label').textContent===text,labels[language]);
    for(const width of [320,390,768,1440]) {await page.setViewportSize({width,height:1000});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${language} overflow at ${width}`);}
    await page.setViewportSize({width:390,height:844});
    await page.locator('#demo-toggle').click();await page.waitForFunction(()=>document.querySelector('#action-dialog').open);
    if(language==='en') await scan();
    await page.locator('#dialog-confirm').click();
    await page.locator('#participate-button').click();
    await page.locator('#referrer-input').fill('0x2222222222222222222222222222222222222222');
    await page.locator('#referrer-consent').check();
    await select('en');await scan();await select(language);
    assert.equal(await page.locator('#referrer-input').inputValue(),'0x2222222222222222222222222222222222222222');
    assert(await page.locator('#referrer-consent').isChecked());
    await page.locator('#dialog-confirm').click();await page.waitForFunction(()=>document.querySelector('#shrine').classList.contains('lit'));
    assert.notEqual(await page.locator('.incense-stick i').evaluate(el=>getComputedStyle(el).boxShadow),'none');
    assert.equal(await page.locator('.smoke').first().evaluate(el=>getComputedStyle(el).animationName),'smoke-rise');
    if(['zh-TW','ja','ko'].includes(language)) await page.locator('#ritual').screenshot({path:`artifacts/experience-${language}-lit.png`});
    await select('en');await scan();
    assert(await page.locator('#participate-button').isDisabled());
    await page.locator('#claim-all').click();await scan();await page.locator('#dialog-confirm').click();await page.waitForFunction(()=>document.querySelector('#claimable-amount').textContent==='0');
    await scan();
    if(language==='ko') {
      const claimed=await page.locator('#claimed-amount').textContent(), referrer=await page.locator('#referrer-value').textContent();
      await page.clock.fastForward(await page.evaluate(()=>new Date('2026-12-03T16:00:01Z').getTime()-Date.now()));
      assert.equal(await page.locator('#shrine').evaluate(el=>el.classList.contains('lit')),true,'Beijing midnight does not end the 24-hour incense window');
      assert.equal(await page.locator('.smoke').first().evaluate(el=>getComputedStyle(el).display),'block');
      assert.equal(await page.locator('#claimed-amount').textContent(),claimed,'midnight must preserve claimed rewards');
      assert.equal(await page.locator('#referrer-value').textContent(),referrer,'midnight must preserve referrer');
      assert.equal(await page.locator('#participate-button').isDisabled(),false);
      await page.locator('#participate-button').click();await page.locator('#dialog-confirm').click();
      await page.waitForFunction(()=>document.querySelector('#participate-button').disabled && document.querySelector('#incense-status').textContent.includes('23:59'));
      await page.clock.fastForward(await page.evaluate(()=>new Date('2026-12-04T15:10:00Z').getTime()-Date.now()));
      assert.equal(await page.locator('#shrine').evaluate(el=>el.classList.contains('lit')),true,'second participation replaces the original expiry');
      await page.clock.fastForward(3600000);
      assert.equal(await page.locator('#shrine').evaluate(el=>el.classList.contains('lit')),false,'incense expires after the latest participation plus 24 hours');
      assert.equal(await page.locator('.smoke').first().evaluate(el=>getComputedStyle(el).display),'none');
    }
    await page.locator('#demo-toggle').click();
  }
  await select('ja');await page.reload();assert.equal(await page.locator('#language-select').inputValue(),'ja');
  for(const pathname of ['rules.html','testnet/dapp/','testnet/dapp/rules.html','testnet/fast/dapp/','testnet/fast/dapp/rules.html']) {
    await page.goto(base+pathname);await page.waitForSelector('#language-select');assert.equal(await page.locator('#language-select').inputValue(),'ja');
    await select('en');await scan();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${pathname} overflow`);
    await select('ja');
  }
  const s={start:1796227200n,day:0n,period:86400n,timestamp:1796313599,loadedAt:1000};
  assert.equal(periodRemaining(s,1000),1);assert.equal(periodExpired(s,2000),true);assert.equal(periodExpired(s,1000),false);
  assert.equal(periodExpired({...s,day:1n,timestamp:1796313600},2000),false);
  const accelerated={start:120n,day:0n,period:60n,timestamp:179,loadedAt:1000};
  assert.equal(periodExpired(accelerated,2000),true);assert.equal(periodExpired(null),false);
  await page.goto(base);await select('en');await page.setViewportSize({width:1440,height:1100});await page.screenshot({path:'artifacts/experience-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'artifacts/experience-mobile.png',fullPage:true});
  fs.writeFileSync('artifacts/translation-missing.json',JSON.stringify([...missing],null,2));
  assert.deepEqual(errors,[]);
  if(missing.size)console.log('Missing translations:',JSON.stringify([...missing],null,2));
  assert.equal(missing.size,0,'all exercised copy is translated');
  console.log('PASS five languages, 320–1440px layouts, dialogs preserve consent, claims, 24-hour incense renewal across midnight, mining clocks, persistence and rules');
} finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
