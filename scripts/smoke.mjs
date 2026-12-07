import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'artifacts');
fs.mkdirSync(output, { recursive: true });
const executablePath = process.env.BROWSER_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].find(p => fs.existsSync(p));
const port = process.env.TEST_PORT || '4781';
const origin = `http://127.0.0.1:${port}`;
const base = `${origin}/cai-dapp/`;
const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  cwd: root, env: { ...process.env, PORT: port, BASE_PATH: '/cai-dapp' }, windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe']
});
let browser;
const errors = [];
const forbiddenMethods = [];
const checks = [];
async function ready() {
  for (let n=0; n<50; n++) {
    try { if ((await fetch(base)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Local server did not become ready');
}
async function hasText(page, selector, expected) {
  await page.waitForFunction(({selector, expected}) => document.querySelector(selector)?.textContent.includes(expected), {selector, expected});
}
async function confirm(page) { await page.locator('#dialog-confirm').click(); }
async function noOverflow(page, label) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${label}: horizontal page overflow`);
}
try {
  await ready();
  browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1040 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  await context.addInitScript(() => {
    window.walletCalls = [];
    window.audioStarts = [];
    const startAudio=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){window.audioStarts.push({duration:this.buffer?.duration,loop:this.loop});return startAudio.apply(this,args);};
    const listeners = {};
    window.ethereum = {
      request: async ({method}) => {
        window.walletCalls.push(method);
        if (method === 'eth_requestAccounts') return ['0x3333333333333333333333333333333333333333'];
        if (method === 'eth_chainId') return '0x38';
        if (method === 'eth_getBalance') return '0xde0b6b3a7640000';
        throw new Error('Unexpected wallet method: ' + method);
      },
      on: (name, fn) => { listeners[name] = fn; },
      removeListener: (name) => { delete listeners[name]; },
      emit: (name, value) => listeners[name]?.(value)
    };
    // Verify prerecorded voice works even when browser speech synthesis is unavailable.
    Object.defineProperty(window,'speechSynthesis',{value:undefined,configurable:true});
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  page.setDefaultTimeout(10000);
  await page.goto(base);
  await page.locator('.caishen').evaluate(img => img.decode());
  assert.equal(await page.locator('#stat-addresses').textContent(), '—');
  assert((await page.locator('.stats-strip .stat').nth(1).textContent()).includes('10,000'));
  assert.deepEqual(await page.locator('.emission-chart b').allTextContents(),['10,000','5,000','2,500','1,250','625']);
  assert(await page.locator('#claim-all').isDisabled());
  assert.deepEqual(await page.evaluate(() => window.walletCalls), []);
  await noOverflow(page, 'desktop');
  await page.screenshot({ path: path.join(output, 'desktop-preview.png') });
  checks.push('Default preview has no invented chain data and no wallet calls');

  assert.deepEqual(await page.evaluate(()=>window.audioStarts),[]);
  await page.evaluate(async()=>{window.audioProbe=(await import('./audio.js')).sound;});
  await page.locator('#music-toggle').click();
  await page.waitForFunction(()=>{const sound=window.audioProbe;if(!sound.musicSource||sound.context.state!=='running')return false;const data=new Float32Array(sound.analyser.fftSize);sound.analyser.getFloatTimeDomainData(data);return data.some(n=>Math.abs(n)>.005);});
  assert(await page.evaluate(async()=>{const{sound}=await import('./audio.js');return sound.musicSource.loop&&sound.musicSource.buffer.duration>45;}));
  await page.locator('#music-toggle').click();
  assert(await page.evaluate(async()=>!(await import('./audio.js')).sound.musicSource));
  await page.locator('#test-sound').click();
  await page.waitForFunction(()=>{const sound=window.audioProbe;return [...sound.effects].some(source=>source.buffer===sound.buffers.get('fortune'));});
  await page.waitForFunction(()=>{const sound=window.audioProbe;const data=new Float32Array(sound.analyser.fftSize);sound.analyser.getFloatTimeDomainData(data);return data.some(n=>Math.abs(n)>.005);});
  const fortuneDuration=await page.evaluate(async()=>(await import('./audio.js')).sound.buffers.get('fortune').duration);
  assert(fortuneDuration>1&&fortuneDuration<6);
  await page.locator('#test-incense').click();
  await page.waitForFunction(()=>{const sound=window.audioProbe;return [...sound.effects].some(source=>source.buffer===sound.buffers.get('incense'));});
  const incenseDuration=await page.evaluate(()=>window.audioProbe.buffers.get('incense').duration);
  assert(incenseDuration>1&&incenseDuration<4);
  assert(await page.evaluate(()=>{const a=window.audioProbe.buffers.get('incense').getChannelData(0),b=window.audioProbe.buffers.get('fortune').getChannelData(0);return a.length!==b.length||a.some((sample,index)=>sample!==b[index]);}), 'two distinct voice clips');
  assert((await page.locator('#audio-status').textContent()).includes('来财来财'));
  await page.locator('#effects-toggle').click();
  assert(await page.evaluate(async()=>{const{sound}=await import('./audio.js');return !sound.effectsEnabled&&sound.effects.size===0;}));
  await page.locator('#effects-toggle').click();
  await page.evaluate(async()=>{const{sound}=await import('./audio.js');sound.stopEffects();window.audioStarts=[];});
  checks.push('Both new Chinese voice clips decode and play without speechSynthesis; separate audition buttons, pause and mute work');

  await page.locator('#demo-toggle').click();
  await page.getByRole('button', {name: '取消', exact: true}).click();
  assert.equal(await page.locator('#stat-addresses').textContent(), '—');
  await page.locator('#demo-toggle').click();
  await confirm(page);
  await hasText(page, '#stat-addresses', '128');
  await page.locator('#participate-button').click();
  assert.equal(await page.locator('#referrer-input').inputValue(), '');
  await confirm(page);
  await hasText(page, '#participate-label', '今日已点香');
  assert(await page.locator('#participate-button').isDisabled());
  assert.equal(await page.locator('#stat-addresses').textContent(), '129');
  assert((await page.locator('#shrine').getAttribute('class')).includes('lit'));
  checks.push('Participation is optional-referral, exactly once per day, and lights incense');

  await page.locator('#bind-referrer').click();
  await page.locator('#referrer-input').fill('0x1111111111111111111111111111111111111111');
  await page.locator('#referrer-consent').check();
  await confirm(page);
  assert(await page.locator('#action-dialog').isVisible());
  await hasText(page, '#toast', '不能将自己');
  await page.locator('#referrer-input').fill('0x2222222222222222222222222222222222222222');
  await confirm(page);
  await hasText(page, '#bind-referrer', '已绑定');
  assert(await page.locator('#bind-referrer').isDisabled());
  assert.equal(await page.locator('#referral-bonus').textContent(), '+15%');
  assert.equal(await page.locator('#my-weight').textContent(), '1.15');
  checks.push('Explicit one-time referral binding rejects self-reference and stacks weight');

  await page.locator('[data-tab="claimable"]').click();
  assert.equal(await page.locator('#reward-rows tr').count(), 2);
  await page.locator('#reward-rows button').first().click();
  await confirm(page);
  await page.waitForFunction(() => document.querySelectorAll('#reward-rows tr').length === 1);
  await page.locator('#claim-all').click();
  await confirm(page);
  await page.waitForFunction(() => document.querySelector('#claim-all').disabled && document.querySelector('#claimable-amount').textContent === '0');
  await page.waitForFunction(duration=>window.audioStarts.filter(item=>item.duration===duration).length===2,fortuneDuration);
  assert.equal(await page.evaluate(duration=>window.audioStarts.filter(item=>item.duration===duration).length,fortuneDuration),2);
  await page.locator('[data-tab="claimed"]').click();
  assert.equal(await page.locator('#reward-rows tr').count(), 2);
  assert.equal(await page.locator('#reward-rows button:enabled').count(), 0);
  await page.locator('[data-tab="locked"]').click();
  assert.equal(await page.locator('#reward-rows tr').count(), 2);
  assert.equal(await page.locator('#reward-rows button:enabled').count(), 0);
  assert.deepEqual(await page.evaluate(() => window.walletCalls), []);
  checks.push('Single and batch claims exclude locked/claimed rewards, with fortune voice each time');

  await page.locator('[data-tab="all"]').click();
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: path.join(output, 'desktop-demo.png'), fullPage: true });
  await page.locator('#demo-toggle').click();
  await page.locator('#connect-wallet').click();
  await confirm(page);
  await hasText(page, '#wallet-label', '0x3333');
  assert.equal(new URL(await page.locator('#referral-link').inputValue()).pathname, '/cai-dapp/');
  const methods = await page.evaluate(() => window.walletCalls);
  forbiddenMethods.push(...methods.filter(method => !['eth_requestAccounts', 'eth_chainId', 'eth_getBalance'].includes(method)));
  assert.deepEqual(methods, ['eth_requestAccounts', 'eth_chainId', 'eth_getBalance']);
  await page.evaluate(() => ethereum.emit('accountsChanged', []));
  await hasText(page, '#wallet-label', '连接钱包');
  checks.push('Wallet connection is read-only; account changes clear the displayed identity');

  await page.goto(base + '?ref=0x2222222222222222222222222222222222222222');
  await page.locator('#demo-toggle').click();
  await confirm(page);
  await page.locator('#participate-button').click();
  assert.equal(await page.locator('#referrer-input').inputValue(), '0x2222222222222222222222222222222222222222');
  await confirm(page);
  assert(await page.locator('#action-dialog').isVisible());
  await page.locator('#referrer-consent').check();
  await confirm(page);
  await hasText(page, '#participate-label', '今日已点香');
  checks.push('Referral links require explicit consent before a local binding');

  for (const width of [320, 375, 390, 768]) {
    await page.setViewportSize({width, height: 844});
    await noOverflow(page, `${width}px`);
  }
  await page.setViewportSize({width:390, height:844});
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({path:path.join(output, 'mobile-demo.png'), fullPage:true});
  await page.goto(base + 'rules.html');
  await noOverflow(page, 'mobile rules');
  assert((await page.locator('body').textContent()).includes('提前买入'));
  assert.deepEqual((await page.locator('.legal-content table tbody tr td:last-child').allTextContents()).map(value=>value.split(' ')[0]),['10,000','5,000','2,500','1,250','625']);
  await page.locator('#test-sound').click();
  await page.waitForFunction(()=>window.audioStarts.length>0);
  assert(await page.locator('#music-toggle').isVisible());
  checks.push('Mobile layouts and public rule disclosures work under the /cai-dapp/ subpath');

  await page.goto(base + 'admin/');
  page.on('dialog', dialog => dialog.accept());
  assert(await page.locator('[data-add="mining"]').isDisabled());
  await page.locator('#admin-demo').click();
  const a='0x4444444444444444444444444444444444444444';
  const b='0x5555555555555555555555555555555555555555';
  await page.locator('#mining-addresses').fill(`${a}\n${a}\n${b}\ninvalid`);
  await page.locator('[data-add="mining"]').click();
  assert.equal(await page.locator('#mining-list li').count(), 0);
  await page.locator('#mining-addresses').fill(`${a}\n${a}\n${b}`);
  await page.locator('[data-add="mining"]').click();
  await page.waitForFunction(() => document.querySelectorAll('#mining-list li').length===2);
  assert.equal(await page.locator('#buy-list li').count(), 0);
  await page.locator('#buy-addresses').fill(a);
  await page.locator('[data-add="buy"]').click();
  await page.waitForFunction(() => document.querySelectorAll('#buy-list li').length===1);
  for(let i=0;i<3;i++)await page.locator('#phase-next').click();
  assert(await page.locator('#phase-next').isDisabled());
  for(let i=0;i<3;i++)await page.locator('#admin-process').click();
  assert.equal(await page.locator('#admin-pending').textContent(), '0');
  assert(await page.locator('#admin-process').isDisabled());
  await noOverflow(page, 'mobile admin');
  assert.deepEqual(await page.evaluate(() => window.walletCalls), []);
  checks.push('Separate whitelist batches validate/deduplicate, stages only advance, and processing is capped');

  assert.deepEqual(forbiddenMethods, []);
  assert.deepEqual(errors, []);
  fs.writeFileSync(path.join(output,'browser-checks.json'),JSON.stringify({passed:checks.length,checks,pageErrors:errors,forbiddenWalletMethods:forbiddenMethods},null,2));
  console.log(checks.map((check,i)=>`${i+1}. PASS ${check}`).join('\n'));
} finally {
  await browser?.close();
  server.kill();
}
