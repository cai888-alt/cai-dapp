import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import hre from 'hardhat';
import { BrowserProvider, JsonRpcSigner, Contract, ContractFactory, ZeroAddress, parseEther } from 'ethers';
import { MANAGER } from '../config/bsc-networks.mjs';
import { installPancakeFixture } from './install-pancake-fixture.mjs';

const require = createRequire(import.meta.url), { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve('dist'), bundle = JSON.parse(fs.readFileSync('dist/testnet/bundle.json', 'utf8'));
const deployment = JSON.parse(fs.readFileSync('config/public-testnet-deployment.json', 'utf8'));
const server = http.createServer((req, res) => {
  const filename = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/cai-dapp/, ''));
  if (!filename.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  const file = fs.existsSync(filename) && fs.statSync(filename).isDirectory() ? path.join(filename, 'index.html') : filename;
  if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.wav': 'audio/wav' };
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/cai-dapp/testnet/dapp/`;
let browser, connection, provider, page;
const checks = [], pageErrors = [], transactions = [];
let outage = false, rejectWallet = false, holdWallet;
const until = async (predicate, label) => { for (let i = 0; i < 250; i++) { if (await predicate()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error(`Timed out: ${label}`); };
const check = label => { checks.push(label); console.log(`PASS ${label}`); };
try {
  connection = await hre.network.create({ network: 'localtest', override: { chainId: 97 } });
  await installPancakeFixture(connection, 'testnet');
  const rpc = (method, params = []) => connection.provider.request({ method, params });
  await rpc('hardhat_impersonateAccount', [MANAGER]); await rpc('hardhat_setBalance', [MANAGER, `0x${parseEther('50').toString(16)}`]);
  provider = new BrowserProvider(connection.provider, undefined, { cacheTimeout: -1 });
  const manager = new JsonRpcSigner(provider, MANAGER), other = await provider.getSigner(0), otherAddress = await other.getAddress();
  const mining = await new ContractFactory(bundle.contracts.CaiMining.abi, bundle.contracts.CaiMining.bytecode, manager).deploy(MANAGER, MANAGER, MANAGER, bundle.network.router, { gasLimit: 15000000 });
  await mining.waitForDeployment(); assert.equal(await mining.getAddress(), deployment.mining, 'fresh local manager nonce reproduces public address, but no public transaction is sent');
  const token = new Contract(await mining.token(), bundle.contracts.CaiToken.abi, provider);
  await (await mining.initializePool({ value: parseEther('1') })).wait();
  await (await mining.setMiningWhitelist([MANAGER], true)).wait();
  const block = await provider.getBlock('latest'), start = Math.floor((block.timestamp + 28800) / 86400 + 1) * 86400 - 28800;
  await (await mining.scheduleMining(start)).wait();
  const warp = async timestamp => { await rpc('evm_setNextBlockTimestamp', [timestamp]); await rpc('evm_mine'); };

  browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  await context.route(/https:\/\/(bsc-testnet-dataseed\.bnbchain\.org|bsc-testnet-rpc\.publicnode\.com)\/?/, async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }); return; }
    const data = request.postDataJSON();
    assert.ok(/^eth_(chainId|blockNumber|call|getCode|getBalance|getBlockByNumber|getTransactionReceipt)$/.test(data.method), `public RPC must be read-only: ${data.method}`);
    let response;
    try { if (outage) throw new Error('Test RPC temporarily unavailable'); response = { jsonrpc: '2.0', id: data.id, result: await rpc(data.method, data.params) }; }
    catch (error) { response = { jsonrpc: '2.0', id: data.id, error: { code: -32000, message: error.message } }; }
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(response) });
  });
  const noWallet = await context.newPage(); await noWallet.goto(url); await noWallet.locator('#connect-wallet').click();
  await noWallet.waitForFunction(() => document.querySelector('#toast').textContent.includes('内置浏览器'));
  await noWallet.waitForFunction(() => document.querySelector('#stat-addresses').textContent === '0');
  assert.equal(await noWallet.locator('#total-supply').textContent(), '2,000,000 財'); await noWallet.close(); check('无钱包也可读真实统计，并提供手机钱包内置浏览器指引');
  await context.exposeBinding('localWalletRPC', async (_, { method, params = [] }) => {
    if (method === 'eth_sendTransaction') {
      assert.equal(BigInt(params[0].chainId), 97n);
      if (rejectWallet) return { walletError: true, code: 4001, message: 'User rejected the request' };
      if (holdWallet) await holdWallet;
      transactions.push(params[0]); const hash = await rpc(method, params); await rpc('evm_mine'); return hash;
    }
    return rpc(method, params);
  });
  await context.addInitScript(({ manager }) => {
    const listeners = new Map();
    window.ethereum = {
      chain: '0x38', account: manager,
      on(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
      removeListener(name, fn) { listeners.get(name)?.delete(fn); },
      emit(name, value) { for (const fn of listeners.get(name) ?? []) fn(value); },
      async request({ method, params = [] }) {
        if (method === 'eth_chainId') return this.chain;
        if (['eth_requestAccounts', 'eth_accounts'].includes(method)) return [this.account];
        if (['wallet_switchEthereumChain', 'wallet_addEthereumChain'].includes(method)) { this.chain = '0x61'; this.emit('chainChanged', this.chain); return null; }
        const result = await window.localWalletRPC({ method, params });
        if (result?.walletError) { const error = new Error(result.message); error.code = result.code; throw error; }
        return result;
      },
    };
  }, { manager: MANAGER });
  page = await context.newPage(); page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(url + '?ref=' + otherAddress);
  await page.evaluate(async () => { const { sound } = await import('../../audio.js'); window.effects = []; const play = sound.playEffect.bind(sound); sound.playEffect = async name => { window.effects.push(name); return play(name); }; });
  await page.locator('#connect-wallet').click();
  await page.waitForFunction(() => !document.querySelector('#switch-network').hidden);
  assert.equal(await page.locator('#participate-button').isDisabled(), true); assert.equal(transactions.length, 0);
  await page.locator('#switch-network').click(); await page.waitForFunction(() => document.querySelector('#participate-label').textContent.includes('等待挖矿启动'));
  check('预启动与错误网络禁用付款，切换链 97 后读取链上启动时间');
  await warp(start);
  const refresh = async () => { await page.locator('#refresh-chain').click(); await page.waitForFunction(() => !document.querySelector('#refresh-chain').disabled); };
  await refresh(); assert.equal(await page.locator('#participate-button').isDisabled(), false);
  await page.locator('#participate-button').click(); await page.locator('#dialog-confirm').click();
  assert.equal(await page.locator('#action-dialog').evaluate(el => el.open), true); assert.equal(transactions.length, 0);
  await page.locator('#referrer-consent').check(); rejectWallet = true; await page.locator('#dialog-confirm').click();
  await page.waitForFunction(() => document.querySelector('#transaction-status').textContent.includes('取消'));
  await page.waitForFunction(() => !document.querySelector('#participate-button').disabled);
  assert.equal(await mining.totalParticipations(), 0n); assert.deepEqual(await page.evaluate(() => window.effects), []);
  assert.equal(await page.locator('#shrine').evaluate(el => el.classList.contains('lit')), false); rejectWallet = false;
  check('推荐必须明确确认，取消钱包交易不会记录资格、点香或播放成功音效');
  let release; holdWallet = new Promise(resolve => { release = resolve; });
  await page.locator('#participate-button').click(); await page.locator('#referrer-consent').check(); await page.locator('#dialog-confirm').click();
  await page.waitForFunction(() => document.querySelector('#transaction-status').textContent.includes('请在手机钱包确认'));
  assert.equal(await page.locator('#shrine').evaluate(el => el.classList.contains('lit')), false);
  release(); holdWallet = null;
  await page.waitForFunction(() => document.querySelector('#participate-label').textContent === '今日已上香');
  assert.equal(BigInt(transactions.at(-1).value), parseEther('0.001')); assert.equal(await mining.referrer(MANAGER), otherAddress);
  assert.equal(await mining.totalParticipations(), 1n); assert.equal(await page.locator('#estimated-amount').textContent(), '10,000');
  assert.deepEqual(await page.evaluate(() => window.effects), ['incense']); assert.equal(await page.locator('#participate-button').isDisabled(), true);
  check('确认成功后才点香；0.001 tBNB 固定金额、真实预计奖励、同日重复参与拦截');
  await page.locator('#copy-referral').click(); assert.ok((await page.locator('#referral-link').inputValue()).endsWith('?ref=' + MANAGER));
  await page.evaluate(account => { window.ethereum.account = account; window.ethereum.emit('accountsChanged', [account]); }, otherAddress);
  await page.waitForFunction(() => document.querySelector('#wallet-label').textContent === '连接钱包');
  assert.equal(await page.locator('#estimated-amount').textContent(), '—'); assert.equal(await page.locator('#shrine').evaluate(el => el.classList.contains('lit')), false);
  await page.locator('#connect-wallet').click(); await page.waitForFunction(() => document.querySelector('#participate-label').textContent.includes('仅限挖矿白名单'));
  await (await mining.setMiningWhitelist([otherAddress], true)).wait(); await refresh();
  await page.locator('#participate-button').click(); await page.locator('#referrer-input').fill(''); await page.locator('#dialog-confirm').click();
  await page.waitForFunction(() => document.querySelector('#participate-label').textContent === '今日已上香');
  assert.equal(await mining.referrer(otherAddress), ZeroAddress); assert.equal(await page.locator('#estimated-amount').textContent(), '5,000');
  assert.equal(await page.locator('#my-weight').textContent(), '1.05'); assert.equal(await page.locator('#stat-weight').textContent(), '2.10');
  check('账户切换清除旧奖励；白名单门禁生效，无推荐可参与，双向 5% 权重来自链上');
  await page.locator('#bind-referrer').click(); await page.locator('#referrer-input').fill(MANAGER); await page.locator('#referrer-consent').check(); await page.locator('#dialog-confirm').click();
  await page.waitForFunction(() => !document.querySelector('#connect-wallet').disabled);
  assert.equal(await mining.referrer(otherAddress), ZeroAddress); assert.equal(transactions.length, 2); check('循环推荐由合约预检查拒绝，无额外付款');
  const third = await provider.getSigner(1), thirdAddress = await third.getAddress();
  await page.locator('#bind-referrer').click(); await page.locator('#referrer-input').fill(thirdAddress); await page.locator('#referrer-consent').check(); await page.locator('#dialog-confirm').click();
  await until(async () => await mining.referrer(otherAddress) === thirdAddress, 'late referral bound');
  await page.waitForFunction(() => !document.querySelector('#connect-wallet').disabled);
  assert.equal(await mining.referrer(otherAddress), thirdAddress);
  await (await mining.setMiningWhitelist([thirdAddress], true)).wait(); await (await mining.connect(third).participate(ZeroAddress, { value: parseEther('0.001'), gasLimit: 1500000 })).wait();
  await refresh(); assert.equal(await page.locator('#my-weight').textContent(), '1.10'); assert.equal(await page.locator('#stat-weight').textContent(), '3.20');
  check('首次无推荐参与后可一次补绑，当天双向关系加成叠加，且不可修改');
  await page.locator('#observe-price').click(); await page.locator('#dialog-confirm').click();
  await page.waitForFunction(() => document.querySelector('#transaction-status').textContent.includes('更新价格参考交易已确认'));
  await page.waitForFunction(() => !document.querySelector('#connect-wallet').disabled);
  await warp(start + 1801); await refresh(); await page.locator('#process-funds').click(); await page.locator('#dialog-confirm').click();
  await until(async () => await mining.totalLPLocked() > 0n, 'pending funds processed');
  await page.waitForFunction(() => !document.querySelector('#connect-wallet').disabled);
  assert.ok(await mining.totalLPLocked() > 0n); check('公开价格观察及分批加池入口可执行，后续 LP 链上锁定');
  await warp(start + 86400); await refresh();
  assert.equal(await page.locator('#locked-amount').textContent(), '3,437.5'); assert.equal(await page.locator('#estimated-amount').textContent(), '0');
  await page.locator('#participate-button').click(); await page.locator('#dialog-confirm').click();
  await page.waitForFunction(() => document.querySelector('#participate-label').textContent === '今日已上香');
  await warp(start + 2 * 86400); await refresh();
  await page.locator('#participate-button').click(); await page.locator('#dialog-confirm').click();
  await page.waitForFunction(() => document.querySelector('#participate-label').textContent === '今日已上香');
  await warp(start + 31 * 86400 - 1); await refresh(); assert.equal(await page.locator('#claim-all').isDisabled(), true);
  await warp(start + 31 * 86400); await refresh(); assert.equal(await page.locator('#claimable-amount').textContent(), '3,437.5');
  await page.locator('[data-claim-day="0"]').click(); await page.locator('#dialog-confirm').click();
  await page.waitForFunction(() => document.querySelector('#transaction-status').textContent.includes('已领取 3,437.5'));
  await page.waitForFunction(() => !document.querySelector('#connect-wallet').disabled);
  assert.equal(await token.balanceOf(otherAddress), parseEther('3437.5'));
  assert.equal((await page.evaluate(() => window.effects)).filter(x => x === 'fortune').length, 1);
  await warp(start + 33 * 86400); await refresh(); await page.locator('#claim-all').click(); await page.locator('#dialog-confirm').click();
  await page.waitForFunction(() => document.querySelector('#transaction-status').textContent.includes('已领取 20,000'));
  await page.waitForFunction(() => !document.querySelector('#connect-wallet').disabled);
  assert.equal(await token.balanceOf(otherAddress), parseEther('23437.5')); assert.equal(await page.locator('#claimed-amount').textContent(), '23,437.5');
  assert.equal((await page.evaluate(() => window.effects)).filter(x => x === 'fortune').length, 2);
  check('日终后 30 天边界、逐日领取和批量领取正确；每笔成功领取只播一次恭喜发财');
  const effectsBeforeSwitch = await page.evaluate(() => window.effects.length);
  holdWallet = new Promise(resolve => { release = resolve; });
  await page.locator('#participate-button').click(); await page.locator('#dialog-confirm').click();
  await page.waitForFunction(() => document.querySelector('#transaction-status').textContent.includes('请在手机钱包确认'));
  await page.evaluate(account => { window.ethereum.account = account; window.ethereum.emit('accountsChanged', [account]); }, MANAGER);
  release(); holdWallet = null;
  await page.waitForFunction(() => document.querySelector('#transaction-status').textContent.includes('对应钱包'));
  await page.waitForFunction(() => !document.querySelector('#connect-wallet').disabled);
  assert.equal(await mining.participated(33, otherAddress), true);
  assert.equal(await page.evaluate(() => window.effects.length), effectsBeforeSwitch);
  assert.equal(await page.locator('#estimated-amount').textContent(), '—');
  await page.evaluate(account => { window.ethereum.account = account; }, otherAddress); await page.locator('#connect-wallet').click();
  await page.waitForFunction(() => document.querySelector('#claimed-amount').textContent === '23,437.5');
  check('签名等待期间切换账户，不将旧交易归给新账户，也不误播音效');
  await page.locator('#music-toggle').click(); await page.waitForFunction(() => document.querySelector('#music-toggle').getAttribute('aria-pressed') === 'true');
  assert.ok(await page.evaluate(async () => { const { sound } = await import('../../audio.js'); await new Promise(r => setTimeout(r, 500)); return Boolean(sound.musicSource); }));
  await page.screenshot({ path: 'artifacts/bsc/dapp-mobile.png', fullPage: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'mobile horizontal overflow');
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.screenshot({ path: 'artifacts/bsc/dapp-desktop.png', fullPage: true });
  check('手机与桌面布局无横向溢出，背景音乐及本地音效文件可用');
  outage = true; await refresh();
  assert.ok((await page.locator('#data-status').textContent()).includes('上次读取结果')); assert.equal(await page.locator('#participate-button').isDisabled(), true);
  assert.equal(await page.locator('#claimed-amount').textContent(), '23,437.5'); outage = false; await refresh();
  const txCount = transactions.length;
  await page.evaluate(() => { window.ethereum.chain = '0x38'; window.ethereum.emit('chainChanged', '0x38'); });
  await page.locator('#connect-wallet').click(); await page.waitForFunction(() => !document.querySelector('#switch-network').hidden);
  await page.locator('#participate-button').dispatchEvent('click'); assert.equal(transactions.length, txCount);
  await page.reload(); await page.locator('#connect-wallet').click(); await page.locator('#switch-network').click();
  await page.waitForFunction(() => document.querySelector('#stat-addresses').textContent === '1'); assert.equal(await page.locator('#total-participations').textContent(), '6');
  check('RPC 失败标记旧数据并禁止交易；刷新不丢链上记录，切回主网不能付款');
  await page.evaluate(account => { window.ethereum.account = account; window.ethereum.emit('accountsChanged', [account]); }, otherAddress);
  await page.locator('#connect-wallet').click();
  await page.waitForFunction(() => document.querySelector('#claimed-amount').textContent === '23,437.5');
  // Switching language must preserve the live wallet and independently verified share.
  for (const language of ['zh-TW', 'en', 'ja', 'ko']) {
    await page.selectOption('#language-select', language);
    await page.waitForFunction(lang => document.documentElement.lang === lang, language);
    assert.equal(await page.locator('#wallet-label').textContent(), `${otherAddress.slice(0,6)}…${otherAddress.slice(-4)}`);
    assert.equal(await page.locator('#shrine').evaluate(el => el.classList.contains('lit')), true);
    assert.equal(await page.locator('#participate-button').isDisabled(), true);
  }
  await page.selectOption('#language-select', 'zh-CN');
  // Visual burn time is independent of the mining day. Re-light at midday,
  // recover it without a local hint, and renew before the old flame expires.
  await warp(start + 34 * 86400 + 12 * 3600); await refresh();
  assert.equal(await page.locator('#shrine').evaluate(el => el.classList.contains('lit')), false);
  await page.locator('#participate-button').click(); await page.locator('#dialog-confirm').click();
  await page.waitForFunction(() => document.querySelector('#participate-label').textContent === '今日已上香');
  const firstEvent = (await mining.queryFilter(mining.filters.Participation(otherAddress,34n))).find(event=>event.args.newShare);
  const firstLit = (await provider.getBlock(firstEvent.blockNumber)).timestamp;
  await warp(firstLit + 3600);
  const sharesBeforeDuplicate=await mining.totalParticipations();
  await (await mining.connect(other).participate(ZeroAddress,{value:parseEther('0.001'),gasLimit:1500000})).wait();
  assert.equal(await mining.totalParticipations(),sharesBeforeDuplicate);
  await refresh();assert((await page.locator('#incense-status').textContent()).includes('22:59'),'duplicate payment does not restart the burn timer');
  await warp(start + 35 * 86400); await refresh();
  assert.equal(await page.locator('#shrine').evaluate(el => el.classList.contains('lit')), true,'midnight preserves incense');
  assert.equal(await page.locator('#participate-button').isDisabled(),false,'the new mining day remains available while incense is lit');
  await page.evaluate(()=>{for(const key of Object.keys(localStorage))if(key.startsWith('cai:incense:'))localStorage.removeItem(key);});
  await page.reload();await page.waitForFunction(()=>document.querySelector('#data-status').textContent.includes('已核验'));
  await page.evaluate(account=>{window.ethereum.account=account;window.ethereum.chain='0x61';},otherAddress);
  await page.locator('#connect-wallet').click();await page.waitForFunction(()=>document.querySelector('#shrine').classList.contains('lit'));
  assert((await page.locator('#incense-status').textContent()).includes('12:'),'cold reload recovers original block time, not a new 24 hours');
  await warp(start + 35 * 86400 + 3600); await refresh();
  await page.locator('#participate-button').click();await page.locator('#dialog-confirm').click();
  await page.waitForFunction(()=>document.querySelector('#participate-label').textContent==='今日已上香');
  const secondEvent=(await mining.queryFilter(mining.filters.Participation(otherAddress,35n))).find(event=>event.args.newShare);
  const secondLit=(await provider.getBlock(secondEvent.blockNumber)).timestamp;
  await warp(firstLit+86400+1);await refresh();
  assert.equal(await page.locator('#shrine').evaluate(el=>el.classList.contains('lit')),true,'a new eligible participation replaces the previous expiry');
  await warp(secondLit+86400-4);await refresh();
  const savedRewards = await page.locator('#claimed-amount').textContent();
  outage = true;await refresh();
  await page.waitForFunction(() => !document.querySelector('#shrine').classList.contains('lit'));
  assert.equal(await page.locator('.smoke').first().evaluate(el => getComputedStyle(el).display), 'none');
  assert.equal(await page.locator('.incense-stick i').evaluate(el => getComputedStyle(el).boxShadow), 'none');
  assert.equal(await page.locator('#participate-button').isDisabled(), true);
  assert.equal(await page.locator('#claimed-amount').textContent(), savedRewards);
  outage = false; await refresh();
  assert.equal(await page.locator('#shrine').evaluate(el => el.classList.contains('lit')), false, 'rereading the old block must not relight expired incense');
  await warp(secondLit+86400); await refresh();
  assert.equal(await page.locator('#participate-button').isDisabled(), false);
  assert.equal(await page.locator('#shrine').evaluate(el => el.classList.contains('lit')), false);
  check('五语切换保留账户；香火跨零点保留、有效参与重新计时24小时、重复付款不续时、无缓存刷新恢复链上时间、到期断网仍熄灭');
  assert.deepEqual(pageErrors, []);
  const result = { checks, simulatedTransactions: transactions.length, publicTransactionsSent: 0, pageErrors };
  fs.writeFileSync('artifacts/bsc/dapp-browser-results.json', JSON.stringify(result, null, 2)); console.log(JSON.stringify(result, null, 2));
} catch (error) {
  if (page) { await page.screenshot({ path: 'artifacts/bsc/dapp-failure.png', fullPage: true }).catch(() => {}); console.error('UI', (await page.locator('body').innerText()).slice(0, 6000)); }
  console.error('Page errors', pageErrors); throw error;
} finally { provider?.destroy(); await browser?.close(); await connection?.close(); await new Promise(resolve => server.close(resolve)); }
