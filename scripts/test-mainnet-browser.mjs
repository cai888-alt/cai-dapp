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
  if (fs.existsSync(filename) && fs.statSync(filename).isDirectory()) filename = path.join(filename, 'index.html');
  if (!fs.existsSync(filename)) { res.writeHead(404).end(); return; }
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
  res.writeHead(200, { 'Content-Type': types[path.extname(filename)] || 'application/octet-stream' }); fs.createReadStream(filename).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/cai-dapp/mainnet/`;
const bundle = JSON.parse(fs.readFileSync('dist/mainnet/bundle.json', 'utf8'));
const checks = [], transactions = [], pageErrors = [], requests = [];
let browser, connection, provider, page, estimateFailure = false, sendMode = 'normal';
fs.mkdirSync('artifacts/mainnet', { recursive: true });
try {
  connection = await hre.network.create({ network: 'localtest', override: { chainId: 56, throwOnTransactionFailures: false } });
  await installPancakeFixture(connection, 'mainnet');
  const rpc = (method, params = []) => connection.provider.request({ method, params });
  await rpc('hardhat_impersonateAccount', [MANAGER]);
  await rpc('hardhat_setBalance', [MANAGER, '0x0']);
  provider = new BrowserProvider(connection.provider, undefined, { cacheTimeout: -1 });
  let snap = await rpc('evm_snapshot');
  browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', acceptDownloads: true });
  await context.route('**/*', route => {
    if (!route.request().url().startsWith(`http://127.0.0.1:${server.address().port}/`)) { requests.push(route.request().url()); return route.abort(); }
    return route.continue();
  });
  const noWallet = await context.newPage();
  await noWallet.goto(url); await noWallet.locator('#connect').click();
  await noWallet.waitForFunction(() => document.querySelector('#status').textContent.includes('没有检测到钱包'));
  assert.equal(await noWallet.locator('#deploy').isDisabled(), true); await noWallet.close();
  checks.push('普通手机浏览器提供钱包内置浏览器指引，不发起签名');
  await context.exposeBinding('localWalletRPC', async (_, { method, params = [] }) => {
    if (method === 'eth_estimateGas' && estimateFailure) { estimateFailure = false; throw new Error('模拟 RPC 估算失败'); }
    if (method === 'eth_sendTransaction') {
      const tx = params[0]; assert.equal(BigInt(tx.chainId), 56n); assert.equal(BigInt(tx.value), 0n);
      assert.equal(tx.from.toLowerCase(), MANAGER.toLowerCase()); assert.ok(!tx.to);
      assert.ok(tx.data.startsWith(bundle.contracts.CaiMining.bytecode));
      const actual = { ...tx };
      if (sendMode === 'revert') actual.gas = '0x200000';
      if (sendMode === 'replacement') { actual.to = MANAGER; actual.data = '0x'; actual.gas = '0x5208'; }
      // This provider is the in-process EDR simulation, never a public RPC.
      const hash = await rpc(method, [actual]); await rpc('evm_mine'); await rpc('evm_mine');
      transactions.push({ hash, requested: tx, mode: sendMode });
      if (sendMode === 'lost-response') throw new Error('模拟钱包响应中断；请检查交易记录');
      return hash;
    }
    return rpc(method, params);
  });
  await context.addInitScript(({ manager }) => {
    const listeners = new Map();
    window.ethereum = {
      chain: '0x61', account: manager, rejectNext: false, changeOnEstimate: false,
      on(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
      removeListener(name, fn) { listeners.get(name)?.delete(fn); },
      emit(name, value) { for (const fn of listeners.get(name) ?? []) fn(value); },
      async request({ method, params = [] }) {
        if (method === 'eth_chainId') return this.chain;
        if (['eth_requestAccounts', 'eth_accounts'].includes(method)) return [this.account];
        if (method === 'wallet_switchEthereumChain') { assertChain(params[0].chainId); this.chain = '0x38'; this.emit('chainChanged', this.chain); return null; }
        if (method === 'eth_sendTransaction' && this.rejectNext) { this.rejectNext = false; const error = new Error('User rejected'); error.code = 4001; throw error; }
        const result = await window.localWalletRPC({ method, params });
        if (method === 'eth_estimateGas' && this.changeOnEstimate) { this.changeOnEstimate = false; this.chain = '0x61'; this.emit('chainChanged', this.chain); }
        return result;
      },
    };
    function assertChain(chain) { if (chain !== '0x38') throw new Error('Wrong switch target'); }
  }, { manager: MANAGER });
  page = await context.newPage(); page.on('pageerror', error => pageErrors.push(error.message));
  const text = async expected => {
    await page.waitForFunction(value => document.querySelector('#status').textContent.includes(value) && !document.querySelector('#connect').disabled, expected, { timeout: 45000 });
  };
  const checkFees = async () => { await page.locator('#preflight').click(); await text('可以由指定钱包'); };
  const reset = async () => {
    await rpc('evm_revert', [snap]); snap = await rpc('evm_snapshot');
    await rpc('hardhat_setBalance', [MANAGER, `0x${parseEther('1').toString(16)}`]);
    sendMode = 'normal';
    await page.evaluate(() => localStorage.removeItem('cai-mainnet-deployment-v1'));
    await page.reload(); await page.locator('#switch').click(); await text('钱包已连接主网');
  };
  await page.goto(url); await page.locator('#connect').click(); await text('请切换到 BSC 主网');
  assert.equal(transactions.length, 0); assert.equal(await page.locator('#deploy').isDisabled(), true);
  checks.push('测试网连接被拒绝，交易明确携带主网链 ID');
  await page.locator('#switch').click(); await text('钱包已连接主网');
  await page.locator('#preflight').click(); await text('等待补充主网 BNB');
  assert.equal(await page.locator('#deploy').isDisabled(), true); assert.equal(transactions.length, 0);
  checks.push('零余额可检查部署费用，余额不足禁止签名');
  const accounts = await rpc('eth_accounts');
  await page.evaluate(address => { window.ethereum.account = address; window.ethereum.emit('accountsChanged', [address]); }, accounts[1]);
  await page.locator('#connect').click(); await text('钱包已连接主网');
  assert.equal(await page.locator('#preflight').isDisabled(), true);
  await page.locator('#deploy').dispatchEvent('click'); await text('指定管理钱包');
  assert.equal(transactions.length, 0); checks.push('非管理账户即使强制触发按钮也无法部署');
  await page.evaluate(address => { window.ethereum.account = address; window.ethereum.emit('accountsChanged', [address]); }, MANAGER);
  await page.locator('#connect').click(); await text('钱包已连接主网');
  await rpc('hardhat_setBalance', [MANAGER, `0x${parseEther('1').toString(16)}`]);
  estimateFailure = true; await page.locator('#preflight').click(); await text('部署费用估算');
  assert.equal(await page.locator('#deploy').isDisabled(), true); checks.push('节点估算失败时停止，不使用过期费用签名');
  await checkFees(); await page.evaluate(() => window.ethereum.changeOnEstimate = true);
  await page.locator('#deploy').click(); await text('请');
  assert.equal(transactions.length, 0); assert.equal(await page.locator('#deploy').isDisabled(), true);
  checks.push('估算期间切换网络会中断部署');
  await page.locator('#switch').click(); await text('钱包已连接主网'); await checkFees();
  await rpc('hardhat_setBalance', [MANAGER, '0x0']);
  await page.locator('#deploy').click(); await text('主网 BNB 余额不足');
  assert.equal(transactions.length, 0); checks.push('签名前重查余额，余额减少后不会继续发送');
  await rpc('hardhat_setBalance', [MANAGER, `0x${parseEther('1').toString(16)}`]); await checkFees();
  await page.evaluate(() => window.ethereum.rejectNext = true); await page.locator('#deploy').click(); await text('你取消了钱包确认');
  assert.equal(transactions.length, 0);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('cai-mainnet-deployment-v1')).pending ?? null), null);
  checks.push('用户取消签名后清理未发送请求，允许重新检查');

  const secondTab = await context.newPage(); secondTab.on('pageerror', error => pageErrors.push(error.message));
  await secondTab.goto(url); await secondTab.locator('#switch').click();
  await secondTab.locator('#preflight').click(); await secondTab.waitForFunction(() => !document.querySelector('#deploy').disabled);
  await checkFees(); await page.locator('#deploy').click(); await text('主网部署已确认并核验');
  assert.equal(transactions.length, 1);
  await secondTab.locator('#deploy').dispatchEvent('click');
  await secondTab.waitForFunction(() => document.querySelector('#status').textContent.includes('已有部署记录'));
  assert.equal(transactions.length, 1); await secondTab.close(); checks.push('另一标签页的旧部署按钮也不能重复发送');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cai-mainnet-deployment-v1')));
  const mining = new Contract(saved.mining, bundle.contracts.CaiMining.abi, provider);
  assert.equal(await mining.DAY(), 86400n); assert.equal(await mining.LOCK_DAYS(), 30n);
  assert.equal(await mining.startAt(), 0n); assert.equal(await mining.phase(), 0n); assert.equal(await mining.poolInitialized(), false);
  assert.equal(await mining.rewardBudget(1460), parseEther('625'));
  const token = new Contract(saved.token, bundle.contracts.CaiToken.abi, provider);
  assert.equal(await token.balanceOf(MANAGER), parseEther('1000000'));
  assert.equal(await token.balanceOf(saved.mining), parseEther('1000000'));
  assert.equal(await token.tradingOpen(), false);
  checks.push('手机页面在隔离链完成正式字节码部署，分配和时间正确，保持未建池未启动未开盘');
  assert.equal(await page.locator('#deploy').isDisabled(), true);
  await page.reload(); await page.locator('#switch').click(); await text('主网部署已确认并核验');
  assert.equal(transactions.length, 1); assert.equal(await page.locator('#deploy').isDisabled(), true);
  checks.push('刷新后核验原交易和运行代码，禁止重复部署');
  const download = page.waitForEvent('download'); await page.locator('#export').click();
  await (await download).saveAs('artifacts/mainnet/browser-simulated-deployment.json');
  assert.equal(JSON.parse(fs.readFileSync('artifacts/mainnet/browser-simulated-deployment.json')).mining, saved.mining);
  const sourceDownload = await context.request.get(url + 'compiler-input.json');
  assert.equal(sourceDownload.status(), 200);
  assert.equal(await sourceDownload.text(), fs.readFileSync('artifacts/contracts/compiler-input.json', 'utf8'));
  const releaseDownload = await context.request.get(url + 'release.json');
  assert.equal(releaseDownload.status(), 200); assert.equal((await releaseDownload.json()).creationCodeHash, bundle.buildId);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: 'artifacts/mainnet/mobile-deployed.png', fullPage: true });
  checks.push('手机无横向溢出，部署记录与源码验证文件可下载');
  await page.evaluate(() => localStorage.removeItem('cai-mainnet-deployment-v1')); await page.reload();
  await page.locator('#switch').click(); await text('钱包已连接主网');
  await page.locator('#deployment-hash').fill(saved.deploymentHash); await page.locator('#recover').click(); await text('主网部署已确认并核验');
  assert.equal(transactions.length, 1); checks.push('清除本机记录后可凭交易哈希恢复，不发新交易');
  const beforeCode = await rpc('eth_getCode', [saved.token, 'latest']);
  await rpc('hardhat_setCode', [saved.token, '0x60006000fd']);
  await page.locator('#recover').click(); await text('链上代码与本次正式版不一致');
  await rpc('hardhat_setCode', [saved.token, beforeCode]);
  assert.equal(transactions.length, 1); checks.push('恢复时拒绝不匹配的子合约运行代码');
  await page.locator('#deployment-hash').fill('0x' + '12'.repeat(32)); await page.locator('#recover').click(); await text('尚未查到');
  assert.equal(await page.locator('#deploy').isDisabled(), true); checks.push('未知交易哈希不会覆盖已有部署记录');

  await reset(); await checkFees(); sendMode = 'lost-response';
  await page.locator('#deploy').click(); await text('模拟钱包响应中断');
  assert.equal(transactions.length, 2); assert.equal(await page.locator('#deploy').isDisabled(), true);
  await page.reload(); await page.locator('#switch').click(); await text('已有部署请求');
  assert.equal(await page.locator('#deploy').isDisabled(), true);
  await page.locator('#deployment-hash').fill(transactions.at(-1).hash); await page.locator('#recover').click(); await text('主网部署已确认并核验');
  assert.equal(transactions.length, 2); checks.push('已发送但钱包响应丢失时保持防重发状态，可从钱包记录恢复');
  await reset(); await checkFees(); sendMode = 'revert';
  await page.locator('#deploy').click(); await text('原部署请求已失败');
  assert.equal(await page.locator('#preflight').isDisabled(), false);
  checks.push('链上部署回退可识别，确认失败后才释放再次部署');
  await reset(); await checkFees(); sendMode = 'replacement';
  await page.locator('#deploy').click(); await text('原部署请求已失败或被同序号交易替换');
  assert.equal(await page.locator('#preflight').isDisabled(), false);
  checks.push('同序号取消或替换交易不会误报为合约部署成功');

  await reset(); await checkFees();
  await page.screenshot({ path: 'artifacts/mainnet/mobile-ready.png', fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: 'artifacts/mainnet/desktop-ready.png', fullPage: true });
  assert.deepEqual(requests, []); assert.deepEqual(pageErrors, []);
  const report = { checks, simulatedTransactions: transactions.length, publicTransactionsSent: 0, pageErrors };
  fs.writeFileSync('artifacts/mainnet/browser-results.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  if (page) { console.error('Last page status:', await page.locator('#status').textContent().catch(() => 'unavailable')); await page.screenshot({ path: 'artifacts/mainnet/browser-failure.png', fullPage: true }).catch(() => {}); }
  throw error;
} finally {
  provider?.destroy(); await browser?.close(); await connection?.close(); await new Promise(resolve => server.close(resolve));
}
