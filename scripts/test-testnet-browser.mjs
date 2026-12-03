import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import hre from 'hardhat';
import { BrowserProvider, Contract, parseEther } from 'ethers';
import { MANAGER } from '../config/bsc-networks.mjs';
import { installPancakeFixture } from './install-pancake-fixture.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve('dist');
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/cai-dapp\//, '');
  let filename = path.resolve(root, pathname);
  if (!filename.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  if (filename.endsWith(path.sep) || fs.existsSync(filename) && fs.statSync(filename).isDirectory()) filename = path.join(filename, 'index.html');
  if (!fs.existsSync(filename)) { res.writeHead(404).end(); return; }
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
  res.writeHead(200, { 'Content-Type': types[path.extname(filename)] || 'application/octet-stream' }); fs.createReadStream(filename).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const fast = process.argv.includes('--fast');
const period = fast ? 60 : 86400;
const outputDir = fast ? 'artifacts/fast' : 'artifacts/bsc';
fs.mkdirSync(outputDir, { recursive: true });
const url = `http://127.0.0.1:${server.address().port}/cai-dapp/testnet/${fast ? 'fast/' : ''}`;
let browser, connection, provider;
const checks = [], pageErrors = [], transactions = [];
const bundle = JSON.parse(fs.readFileSync(`dist/testnet/${fast ? 'fast/' : ''}bundle.json`, 'utf8'));
async function until(predicate, label) {
  for (let attempt = 0; attempt < 120; attempt++) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 100)); }
  throw new Error(`Timed out: ${label}`);
}
try {
  connection = await hre.network.create({ network: 'localtest', override: { chainId: 97 } });
  await installPancakeFixture(connection, 'testnet');
  const rpc = (method, params = []) => connection.provider.request({ method, params });
  await rpc('hardhat_impersonateAccount', [MANAGER]);
  await rpc('hardhat_setBalance', [MANAGER, `0x${parseEther('50').toString(16)}`]);
  provider = new BrowserProvider(connection.provider, undefined, { cacheTimeout: -1 });
  browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', acceptDownloads: true });
  if (fast) await context.route(/https:\/\/(bsc-testnet-dataseed\.bnbchain\.org|bsc-testnet-rpc\.publicnode\.com)\/?/, async route => {
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }); return; }
    const request = route.request().postDataJSON();
    assert.ok(/^eth_(chainId|blockNumber|call|getCode|getBalance|getBlockByNumber|getTransactionReceipt)$/.test(request.method), 'public requests must only read');
    let data;
    try { data = { jsonrpc: '2.0', id: request.id, result: await rpc(request.method, request.params) }; }
    catch (error) { data = { jsonrpc: '2.0', id: request.id, error: { code: -32000, message: error.message } }; }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data), headers: { 'access-control-allow-origin': '*' } });
  });
  const noWallet = await context.newPage();
  await noWallet.goto(url); await noWallet.locator('#connect').click();
  await noWallet.waitForFunction(() => document.querySelector('#status').textContent.includes('没有检测到钱包'));
  assert.equal(await noWallet.locator('#deploy').isDisabled(), true);
  checks.push('普通手机浏览器显示钱包内置浏览器指引'); await noWallet.close();
  await context.exposeBinding('localWalletRPC', async (_, { method, params = [] }) => {
    if (method === 'eth_sendTransaction') {
      assert.equal(BigInt(params[0].chainId), 97n, 'transaction must explicitly carry chain 97');
      assert.equal(params[0].from.toLowerCase(), MANAGER.toLowerCase());
      transactions.push(params[0]);
      const hash = await rpc(method, params); await rpc('evm_mine'); return hash;
    }
    return rpc(method, params);
  });
  await context.addInitScript(({ manager }) => {
    const listeners = new Map();
    window.ethereum = {
      chain: '0x38', account: manager,
      on(name, handler) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(handler); },
      removeListener(name, handler) { listeners.get(name)?.delete(handler); },
      emit(name, value) { for (const fn of listeners.get(name) ?? []) fn(value); },
      async request({ method, params = [] }) {
        if (method === 'eth_chainId') return this.chain;
        if (['eth_requestAccounts', 'eth_accounts'].includes(method)) return [this.account];
        if (['wallet_switchEthereumChain', 'wallet_addEthereumChain'].includes(method)) {
          if (params[0].chainId !== '0x61') throw new Error('Unexpected chain switch');
          this.chain = '0x61'; this.emit('chainChanged', this.chain); return null;
        }
        return window.localWalletRPC({ method, params });
      },
    };
  }, { manager: MANAGER });
  const page = await context.newPage(); page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(url); await page.locator('#connect').click();
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('请先切换到 BSC 测试网'));
  assert.equal(transactions.length, 0); checks.push('连接主网时禁止部署与发交易');
  await page.locator('#switch').click(); await page.waitForFunction(() => !document.querySelector('#deploy').disabled);
  await page.locator('#deploy').click();
  await page.waitForFunction(() => document.querySelector('#phase').textContent === '准备中', { timeout: 60_000 });
  const miningAddress = await page.locator('#mining-address').inputValue();
  const mining = new Contract(miningAddress, bundle.contracts.CaiMining.abi, provider);
  assert.equal(await mining.owner(), MANAGER); assert.equal(transactions.length, 1);
  checks.push('手机页面通过钱包在隔离本地链完成部署，三类项目钱包正确');
  await page.reload(); await page.locator('#switch').click();
  await page.waitForFunction(() => document.querySelector('#phase').textContent === '准备中');
  assert.equal(await page.locator('#mining-address').inputValue(), miningAddress); assert.equal(transactions.length, 1);
  checks.push('刷新后恢复并核验合约，不重复部署');
  await page.locator('#initialize').click();
  await page.waitForFunction(() => !document.querySelector('#schedule').disabled);
  assert.equal(await mining.poolInitialized(), true); assert.equal(BigInt(transactions.at(-1).value), parseEther('1'));
  await page.locator('#mining-list').fill(MANAGER); await page.locator('#add-miners').click();
  await until(() => mining.miningWhitelist(MANAGER), 'mining whitelist');
  await page.waitForFunction(() => !document.querySelector('#schedule').disabled);
  await page.locator('#schedule').click(); await until(async () => await mining.startAt() !== 0n, 'scheduled start');
  const start = Number(await mining.startAt());
  assert.equal(start % period, fast ? 0 : 57600);
  assert.equal(await mining.DAY(), BigInt(period));
  if (fast) { assert.equal(await mining.FAST_TEST(), true); assert.ok((await page.locator('#fast-dapp-link').getAttribute('href')).endsWith('?mining=' + miningAddress)); }
  await rpc('evm_setNextBlockTimestamp', [start]); await rpc('evm_mine');
  await page.waitForFunction(() => !document.querySelector('#observe').disabled);
  await page.locator('#refresh').click(); await page.waitForFunction(() => document.querySelector('#phase').textContent === '白名单挖矿');
  await page.locator('#observe').click(); await page.waitForFunction(() => !document.querySelector('#observe').disabled);
  const latest = await rpc('eth_getBlockByNumber', ['latest', false]);
  await rpc('evm_setNextBlockTimestamp', [Number(latest.timestamp) + 1801]); await rpc('evm_mine');
  const participationDay = Number(await mining.currentDay());
  await page.locator('#participate').click(); await until(() => mining.participated(participationDay, MANAGER), 'daily qualification');
  await page.waitForFunction(() => document.querySelector('#participation-state').textContent.includes('已有一份资格'));
  assert.ok(await mining.totalLPLocked() > 0n); assert.equal(await mining.totalParticipations(), 1n);
  checks.push('初始化池、挖矿白名单、北京时间启动、固定 0.001 参与与加池成功');
  await page.locator('#public-mining').click(); await page.waitForFunction(() => document.querySelector('#phase').textContent.includes('大众挖矿'));
  await page.locator('#open-trading').click(); await page.waitForFunction(() => document.querySelector('#phase').textContent === '已开放交易');
  await rpc('evm_setNextBlockTimestamp', [start + (participationDay + 31) * period]); await rpc('evm_mine');
  await page.locator('#refresh').click(); await page.waitForFunction(() => !document.querySelector('#claim').disabled);
  await page.locator('#claim').click(); await until(() => mining.claimed(participationDay, MANAGER), 'reward claim');
  await page.waitForFunction(() => document.querySelector('#rewards').textContent.includes('已领取 10000'));
  assert.equal(await mining.totalClaimed(), parseEther('10000'));
  checks.push(fast ? '阶段按钮和期末锁定 30 分钟后的领取在本地时间快进中通过' : '阶段按钮和日终锁定 30 天后的领取在本地时间快进中通过');
  const downloadPromise = page.waitForEvent('download'); await page.locator('#export').click();
  const download = await downloadPromise;
  fs.mkdirSync('artifacts/bsc', { recursive: true });
  await download.saveAs(`${outputDir}/browser-simulated-deployment.json`);
  const saved = JSON.parse(fs.readFileSync(`${outputDir}/browser-simulated-deployment.json`, 'utf8'));
  assert.equal(saved.chainId, 97); assert.equal(saved.mining, miningAddress);
  await page.screenshot({ path: `${outputDir}/testnet-mobile-top.png`, fullPage: false });
  const beforeWrongCode = transactions.length;
  await page.locator('#mining-address').fill(await mining.token()); await page.locator('#restore').click();
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('代码与本次测试版本不一致'));
  assert.equal(transactions.length, beforeWrongCode); checks.push('错误合约代码被拒绝，部署记录可以导出');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'mobile horizontal overflow');
  await page.screenshot({ path: `${outputDir}/testnet-mobile.png`, fullPage: true });
  await page.evaluate(() => { window.ethereum.chain = '0x38'; window.ethereum.emit('chainChanged', '0x38'); document.querySelector('#participate').dispatchEvent(new Event('click')); });
  await page.waitForFunction(() => document.querySelector('#status').classList.contains('error'));
  assert.equal(transactions.length, beforeWrongCode); checks.push('操作期间切回主网，链上交易仍被拦截');
  if (fast) {
    const shrine = await context.newPage(); shrine.on('pageerror', error => pageErrors.push(error.message));
    await shrine.goto(url + 'dapp/?mining=' + await mining.token());
    await shrine.waitForFunction(() => document.querySelector('#data-status').textContent.includes('代码与本次测试版本不一致'));
    assert.equal(transactions.length, beforeWrongCode); checks.push('加速 DApp 拒绝错误代码和不匹配的合约链接');
    await shrine.goto(url + 'dapp/?mining=' + miningAddress);
    await shrine.waitForFunction(() => document.querySelector('#data-status').textContent.includes('已核验'));
    await shrine.locator('#connect-wallet').click(); await shrine.locator('#switch-network').click();
    await shrine.waitForFunction(() => !document.querySelector('#participate-button').disabled);
    assert.equal(await shrine.locator('#claimed-amount').textContent(), '10,000');
    assert.ok((await shrine.locator('#referral-link').inputValue()).includes('mining=' + miningAddress));
    assert.ok((await shrine.locator('body').innerText()).includes('30 分钟'));
    await shrine.evaluate(async () => { const { sound } = await import('../../../audio.js'); window.effects = []; const play = sound.playEffect.bind(sound); sound.playEffect = name => { window.effects.push(name); return play(name); }; });
    const dayA = Number(await mining.currentDay());
    await shrine.locator('#participate-button').click(); await shrine.locator('#dialog-confirm').click();
    await shrine.waitForFunction(() => document.querySelector('#participate-label').textContent === '本期已上香');
    assert.equal(await mining.participated(dayA, MANAGER), true);
    assert.equal(await shrine.locator('#estimated-amount').textContent(), '10,000');
    const warpAndRead = async timestamp => { await rpc('evm_setNextBlockTimestamp', [timestamp]); await rpc('evm_mine'); await shrine.locator('#refresh-chain').click(); await shrine.waitForFunction(() => !document.querySelector('#refresh-chain').disabled); };
    await warpAndRead(start + (dayA + 1) * 60);
    await shrine.locator('#participate-button').click(); await shrine.locator('#dialog-confirm').click();
    await shrine.waitForFunction(() => document.querySelector('#participate-label').textContent === '本期已上香');
    await warpAndRead(start + (dayA + 31) * 60 - 1);
    assert.equal(await shrine.locator('#claim-all').isDisabled(), true);
    assert.equal(await shrine.locator('#locked-amount').textContent(), '20,000');
    await warpAndRead(start + (dayA + 31) * 60);
    assert.equal(await shrine.locator('#claimable-amount').textContent(), '10,000');
    await shrine.locator(`[data-claim-day="${dayA}"]`).click(); await shrine.locator('#dialog-confirm').click();
    await shrine.waitForFunction(() => document.querySelector('#claimed-amount').textContent === '20,000');
    await warpAndRead(start + (dayA + 32) * 60);
    await shrine.locator('#claim-all').click(); await shrine.locator('#dialog-confirm').click();
    await shrine.waitForFunction(() => document.querySelector('#claimed-amount').textContent === '30,000');
    assert.deepEqual(await shrine.evaluate(() => window.effects), ['incense', 'incense', 'fortune', 'fortune']);
    assert.equal(await mining.totalClaimed(), parseEther('30000'));
    checks.push('财神加速 DApp 以 60 秒划分周期，30 分钟边界正确，逐期与批量领取确实到账并播放音效');
    await shrine.locator('#music-toggle').click(); await shrine.waitForFunction(async () => Boolean((await import('../../../audio.js')).sound.musicSource));
    await shrine.screenshot({ path: `${outputDir}/shrine-mobile.png`, fullPage: true });
    assert.ok(await shrine.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await shrine.goto(url + 'dapp/rules.html'); await shrine.locator('a').filter({ hasText: '返回加速 DApp' }).first().click();
    await shrine.waitForFunction(() => document.querySelector('#data-status').textContent.includes('已核验'));
    checks.push('深层路径的图片、声音、移动布局与规则页返回保持可用');
    await shrine.close();
  }
  assert.deepEqual(pageErrors, []);
  console.log(JSON.stringify({ checks, simulatedTransactions: transactions.length, publicTransactionsSent: 0 }, null, 2));
  fs.writeFileSync(`${outputDir}/testnet-browser-results.json`, JSON.stringify({ checks, simulatedTransactions: transactions.length, publicTransactionsSent: 0, pageErrors }, null, 2));
} finally {
  provider?.destroy(); await browser?.close(); await connection?.close(); await new Promise(resolve => server.close(resolve));
}
