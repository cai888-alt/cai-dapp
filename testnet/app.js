import { BrowserProvider, Contract, ContractFactory, getAddress, ZeroAddress, parseEther, formatEther, keccak256 } from './vendor/ethers.min.js';
import { requireTestnet, requireMatchingRuntime, nextBeijingMidnight, parseStart } from './safety.js';

const $ = id => document.getElementById(id);
const bundle = await fetch('bundle.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('无法加载测试版本。'); return r.json(); });
if (bundle.network.chainId !== 97) throw new Error('错误的部署网络配置。');
const storageKey = 'cai-testnet-deployment-v1';
let injected, provider, account, mining, token, oracle, address, busy = false, offset = 0, claimable = [], state;
let record = {};
try { record = JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch {}
function persist() { try { localStorage.setItem(storageKey, JSON.stringify(record)); } catch {} }
function status(text, error = false) { $('status').textContent = text; $('status').classList.toggle('error', error); }
function money(value) { return formatEther(value); }
function same(a, b) { return a?.toLowerCase() === b?.toLowerCase(); }
function explorerLink(label, value, kind = 'address') { const a = document.createElement('a'); a.href = `${bundle.network.explorer}/${kind}/${value}`; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = label; return a; }
function log(text, hash) {
  const li = document.createElement('li'); li.textContent = `${new Date().toLocaleTimeString()} · ${text} `;
  if (hash) li.append(explorerLink('查看测试网交易', hash, 'tx'));
  $('log').prepend(li);
}
function friendly(error) {
  if (error.code === 4001 || error.code === 'ACTION_REJECTED') return '你取消了钱包确认，未提交交易。';
  return error.shortMessage || error.reason || error.message || '操作失败，请刷新链上状态后重试。';
}
function controls() {
  const ready = !!provider && !!account && !busy;
  document.querySelectorAll('[data-wallet]').forEach(b => b.disabled = !ready);
  document.querySelectorAll('[data-contract]').forEach(b => b.disabled = !ready || !mining);
  document.querySelectorAll('[data-admin]').forEach(b => b.disabled = !ready || !mining || !same(account, bundle.manager));
  $('deploy').disabled = !ready || !same(account, bundle.manager) || !!mining || !!record.pendingDeployment;
  $('export').disabled = !mining || busy;
  $('claim').disabled = !ready || !mining || claimable.length === 0;
  $('previous').disabled = !ready || !mining || offset === 0;
  $('next').disabled = !ready || !mining || offset + 100 >= Number(state?.participationCount ?? 0);
  if (state) {
    $('initialize').disabled ||= state.initialized;
    $('schedule').disabled ||= !state.initialized || state.startAt !== 0n;
    $('public-mining').disabled ||= state.phase !== 1n;
    $('open-trading').disabled ||= state.phase !== 2n;
    $('participate').disabled ||= state.phase === 0n || state.participated || (state.phase === 1n && !state.whitelisted);
    $('bind').disabled ||= state.referrer !== ZeroAddress;
  }
}
async function action(fn) {
  if (busy) return;
  busy = true; controls();
  try { await fn(); } catch (error) { status(friendly(error), true); log(friendly(error)); }
  finally { busy = false; controls(); }
}
async function verifyDependencies() {
  await requireTestnet(injected);
  await Promise.all(bundle.dependencies.map(async item => {
    if (keccak256(await provider.getCode(item.address)) !== item.codeHash) throw new Error('PancakeSwap 依赖代码核验未通过，已停止。');
  }));
  const router = new Contract(bundle.network.router, ['function factory() view returns(address)', 'function WETH() view returns(address)'], provider);
  if (!same(await router.factory(), bundle.network.factory) || !same(await router.WETH(), bundle.network.wrappedNative)) throw new Error('路由配置不匹配。');
}
async function session(ownerOnly = false) {
  if (!injected || !provider) throw new Error('请先连接钱包。');
  await requireTestnet(injected);
  const accounts = await injected.request({ method: 'eth_accounts' });
  if (!accounts[0] || !same(accounts[0], account)) throw new Error('钱包账户已变化，请重新连接。');
  if (ownerOnly && !same(account, bundle.manager)) throw new Error('请切换到指定管理钱包。');
  return provider.getSigner(account);
}
async function sendTransaction(request, label, { ownerOnly = false, minimumGas = 0n, deployment = false } = {}) {
  const signer = await session(ownerOnly);
  await verifyDependencies();
  const tx = { ...request, chainId: 97, type: 0 };
  const estimate = await signer.estimateGas(tx);
  tx.gasLimit = estimate * 125n / 100n;
  if (tx.gasLimit < minimumGas) tx.gasLimit = minimumGas;
  tx.gasPrice = BigInt(await provider.send('eth_gasPrice', []));
  const maximum = BigInt(tx.value || 0) + tx.gasLimit * tx.gasPrice;
  if (await provider.getBalance(account) < maximum) throw new Error(`测试币不足，本次含 Gas 上限约需 ${money(maximum)} tBNB。请先领取测试币。`);
  status(`${label}：请在手机钱包确认。金额 ${money(BigInt(tx.value || 0))} tBNB，Gas 以上限估算展示在钱包中。`);
  await session(ownerOnly);
  const response = await signer.sendTransaction(tx);
  if (deployment) { record.pendingDeployment = response.hash; record.buildId = bundle.buildId; persist(); $('deployment-hash').value = response.hash; }
  log(`${label}已提交，等待链上确认`, response.hash);
  status('交易已提交，等待测试网确认…');
  let receipt;
  try { receipt = await response.wait(2); }
  catch (error) {
    if (error.code === 'TRANSACTION_REPLACED' && !error.cancelled && error.receipt?.status === 1) receipt = error.receipt;
    else {
      if (deployment && (error.receipt?.status === 0 || error.cancelled)) { delete record.pendingDeployment; persist(); }
      throw error;
    }
  }
  if (!receipt || receipt.status !== 1) throw new Error('链上交易未成功，请查看交易记录。');
  log(`${label}已确认`, receipt.hash);
  status(`${label}已在测试网确认。`);
  return receipt;
}
async function contractTransaction(method, args, label, options = {}) {
  if (!mining) throw new Error('请先部署或恢复测试合约。');
  await session(options.ownerOnly);
  await validate(address);
  const request = await mining[method].populateTransaction(...args, { value: options.value ?? 0n });
  const receipt = await sendTransaction(request, label, options);
  const logs = receipt.logs.map(item => { try { return mining.interface.parseLog(item); } catch { return null; } });
  if (logs.some(item => item?.name === 'ProcessingDeferred')) {
    log('资金处理暂缓，保留待处理余额；成功的挖矿资格不受影响。');
    status(`${label}成功。买币加池暂缓，稍后可重试。`);
  }
  await refresh(false);
  return receipt;
}
async function validate(candidate) {
  await session();
  const target = getAddress(candidate);
  requireMatchingRuntime(await provider.getCode(target), bundle.contracts.CaiMining);
  const candidateMining = new Contract(target, bundle.contracts.CaiMining.abi, provider);
  const [owner, lpHolder, router, wrapped, tokenAddress, oracleAddress, pair] = await Promise.all([
    candidateMining.owner(), candidateMining.initialLPHolder(), candidateMining.router(), candidateMining.wrappedNative(), candidateMining.token(), candidateMining.oracle(), candidateMining.pair(),
  ]);
  if (!same(owner, bundle.manager) || !same(lpHolder, bundle.manager) || !same(router, bundle.network.router) || !same(wrapped, bundle.network.wrappedNative)) throw new Error('该合约不符合本项目的测试部署配置。');
  requireMatchingRuntime(await provider.getCode(tokenAddress), bundle.contracts.CaiToken);
  requireMatchingRuntime(await provider.getCode(oracleAddress), bundle.contracts.CaiTwapOracle);
  const candidateToken = new Contract(tokenAddress, bundle.contracts.CaiToken.abi, provider);
  const candidateOracle = new Contract(oracleAddress, bundle.contracts.CaiTwapOracle.abi, provider);
  const factory = new Contract(bundle.network.factory, ['function getPair(address,address) view returns(address)'], provider);
  if (!same(await candidateToken.controller(), target) || !same(await candidateToken.pair(), pair) || !same(await candidateOracle.pair(), pair) || !same(await factory.getPair(tokenAddress, wrapped), pair)) throw new Error('代币、价格参考或池地址关联核验失败。');
  mining = candidateMining; token = candidateToken; oracle = candidateOracle; address = target;
  return { mining: target, token: tokenAddress, oracle: oracleAddress, pair };
}
async function restore(candidate) {
  await verifyDependencies();
  const addresses = await validate(candidate);
  record = { ...record, ...addresses, chainId: 97, manager: bundle.manager, router: bundle.network.router, buildId: bundle.buildId };
  delete record.pendingDeployment; persist();
  $('mining-address').value = address;
  $('deployment-links').replaceChildren();
  for (const [label, value] of Object.entries(addresses)) {
    const p = document.createElement('p'); p.append(explorerLink(`${label}: ${value}`, value)); $('deployment-links').append(p);
  }
  await refresh(false);
  status('测试合约代码和关联配置已核验，可以继续操作。');
}
async function recover() {
  await session();
  const hash = $('deployment-hash').value.trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error('请输入完整的部署交易哈希。');
  const receipt = await provider.getTransactionReceipt(hash);
  if (!receipt) throw new Error('交易尚未确认或不在当前测试网，请稍后重试。');
  if (receipt.status !== 1 || !receipt.contractAddress) {
    if (hash === record.pendingDeployment) { delete record.pendingDeployment; persist(); }
    throw new Error('这笔交易未成功部署合约。');
  }
  await restore(receipt.contractAddress);
  record.deploymentHash = hash; record.deploymentBlock = receipt.blockNumber; persist();
}
async function refresh(showStatus = true) {
  if (!provider) throw new Error('请先连接钱包。');
  await session();
  $('balance').textContent = `${money(await provider.getBalance(account))} tBNB`;
  if (!mining) { if (showStatus) status('钱包已连接测试网，可以部署或恢复合约。'); return; }
  const block = await provider.getBlock('latest');
  const [phase, startAt, initialized, pending, pairing, supply, count, whitelisted, referrer] = await Promise.all([
    mining.phase(), mining.startAt(), mining.poolInitialized(), mining.pendingBNB(), mining.liquidityBNB(), token.totalSupply(), mining.participationCount(account), mining.miningWhitelist(account), mining.referrer(account),
  ]);
  state = { phase, startAt, initialized, participationCount: count, whitelisted, referrer, participated: false };
  $('phase').textContent = ['准备中', '白名单挖矿', '大众挖矿 · 未开盘', '已开放交易'][Number(phase)];
  $('pending').textContent = `${money(pending)} / ${money(pairing)} tBNB`;
  $('supply').textContent = `${money(supply)} 財`;
  if (startAt && block.timestamp >= Number(startAt)) {
    const day = await mining.currentDay();
    state.participated = await mining.participated(day, account);
    $('participants').textContent = (await mining.participants(day)).toString();
    $('participation-state').textContent = `当前第 ${day} 天；${state.participated ? '你今天已有一份资格' : '你今天尚未取得资格'}。推荐人：${referrer === ZeroAddress ? '未绑定' : referrer}`;
  } else { $('participants').textContent = '尚未启动'; $('participation-state').textContent = '尚未到挖矿启动时间。'; }
  const date = value => new Date(Number(value) * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
  $('schedule-state').textContent = startAt ? `白名单挖矿启动：${date(startAt)}（北京时间）。` : '尚未安排启动日期。';
  if (!startAt && !$('start-time').value) $('start-time').value = new Date((nextBeijingMidnight(block.timestamp) + 28800) * 1000).toISOString().slice(0, 16);
  const pair = new Contract(await mining.pair(), ['function balanceOf(address) view returns(uint256)'], provider);
  const heldLP = await pair.balanceOf(bundle.manager), lockedLP = await pair.balanceOf(await mining.LP_SINK());
  $('lp-state').textContent = `初始 LP 指定钱包持有 ${money(heldLP)} LP；永久锁定地址持有 ${money(lockedLP)} LP。钱包持仓减少不等于已永久锁定。`;
  const days = await mining.participationDays(account, offset, 100);
  const [today, locked, unlocked, already] = await mining.accountRewards(account, offset, 100);
  claimable = [];
  for (const day of days) if (Number(await mining.unlockAt(day)) <= block.timestamp && !await mining.claimed(day, account)) claimable.push(day);
  $('rewards').textContent = `第 ${Math.floor(offset / 100) + 1} 页，共 ${count} 个参与日。本页：今日预计 ${money(today)} 財；待解锁 ${money(locked)} 財；可领取 ${money(unlocked)} 財；已领取 ${money(already)} 財。`;
  if (showStatus) status('链上状态已刷新。');
  controls();
}
function walletChanged() {
  provider?.destroy(); provider = undefined; account = undefined; mining = undefined; token = undefined; oracle = undefined; state = undefined; claimable = []; offset = 0;
  $('account').textContent = '账户或网络已变化'; $('network').textContent = '请重新连接'; $('balance').textContent = '—';
  $('confirm-referrer').checked = false; status('账户或网络已变化，请重新连接后继续。'); controls();
}
async function connect() {
  injected = window.ethereum ?? window.okxwallet;
  if (!injected?.request) throw new Error('没有检测到钱包，请复制本页网址，在手机钱包的「浏览器 / DApp」中打开。');
  const accounts = await injected.request({ method: 'eth_requestAccounts' });
  const chain = Number(await injected.request({ method: 'eth_chainId' }));
  $('network').textContent = chain === 97 ? 'BSC 测试网 · 97' : `当前 ${chain} · 需要切换测试网`;
  $('account').textContent = accounts[0] ?? '未授权账户';
  await requireTestnet(injected);
  provider?.destroy(); provider = new BrowserProvider(injected, undefined, { cacheTimeout: -1 }); account = getAddress(accounts[0]);
  injected.removeListener?.('accountsChanged', walletChanged); injected.removeListener?.('chainChanged', walletChanged);
  injected.on?.('accountsChanged', walletChanged); injected.on?.('chainChanged', walletChanged);
  await verifyDependencies();
  if (record.mining) await restore(record.mining); else await refresh();
  $('wallet-help').textContent = same(account, bundle.manager) ? '当前为指定管理钱包。' : '当前账户可参与测试；部署和管理需切换到指定管理钱包。';
}
async function switchNetwork() {
  injected = window.ethereum ?? window.okxwallet;
  if (!injected?.request) throw new Error('请在手机钱包的内置浏览器打开本页。');
  try { await injected.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x61' }] }); }
  catch (error) {
    if (error.code !== 4902) throw error;
    await injected.request({ method: 'wallet_addEthereumChain', params: [{ chainId: '0x61', chainName: bundle.network.name, nativeCurrency: { name: 'Test BNB', symbol: 'tBNB', decimals: 18 }, rpcUrls: [bundle.network.rpcUrl], blockExplorerUrls: [bundle.network.explorer] }] });
    await injected.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x61' }] });
  }
  await connect();
}
function list(id) {
  const addresses = [...new Set($(id).value.split(/[\s,，]+/).filter(Boolean).map(getAddress))];
  if (addresses.length < 1 || addresses.length > 100 || addresses.includes(ZeroAddress)) throw new Error('请填写 1～100 个有效的非零地址。');
  return addresses;
}
function sponsor() {
  const value = $('referrer').value.trim();
  if (!value) return ZeroAddress;
  if (!$('confirm-referrer').checked) throw new Error('请先确认填写的推荐人地址。');
  const target = getAddress(value);
  if (target === ZeroAddress || same(target, account)) throw new Error('推荐人不能是零地址或自己。');
  return target;
}
const handlers = {
  connect, switch: switchNetwork, refresh, restore: () => restore($('mining-address').value.trim()), recover,
  deploy: async () => {
    if (mining || record.pendingDeployment) throw new Error('已有部署或待确认的部署交易，请先恢复核验。');
    const signer = await session(true);
    const factory = new ContractFactory(bundle.contracts.CaiMining.abi, bundle.contracts.CaiMining.bytecode, signer);
    const request = await factory.getDeployTransaction(bundle.manager, bundle.manager, bundle.manager, bundle.network.router);
    const receipt = await sendTransaction(request, '部署財测试合约', { ownerOnly: true, deployment: true });
    if (!receipt.contractAddress) throw new Error('未取得合约地址，请通过交易哈希恢复。');
    await restore(receipt.contractAddress);
    record.deploymentHash = receipt.hash; record.deploymentBlock = receipt.blockNumber; persist();
  },
  initialize: () => contractTransaction('initializePool', [], '初始化测试池', { ownerOnly: true, value: parseEther('1') }),
  schedule: async () => {
    await session(true); const block = await provider.getBlock('latest');
    return contractTransaction('scheduleMining', [parseStart($('start-time').value, block.timestamp)], '安排白名单挖矿启动', { ownerOnly: true });
  },
  'add-miners': () => contractTransaction('setMiningWhitelist', [list('mining-list'), true], '添加挖矿白名单', { ownerOnly: true }),
  'remove-miners': () => contractTransaction('setMiningWhitelist', [list('mining-list'), false], '移除挖矿白名单', { ownerOnly: true }),
  'add-buyers': () => contractTransaction('setEarlyBuyers', [list('buyer-list'), true], '添加提前买入白名单', { ownerOnly: true }),
  'remove-buyers': () => contractTransaction('setEarlyBuyers', [list('buyer-list'), false], '移除提前买入白名单', { ownerOnly: true }),
  'public-mining': () => contractTransaction('openPublicMining', [], '开放大众挖矿', { ownerOnly: true }),
  'open-trading': () => contractTransaction('openTrading', [], '开放测试币交易', { ownerOnly: true }),
  participate: async () => {
    await session(); const existing = await mining.referrer(account);
    return contractTransaction('participate', [existing === ZeroAddress ? sponsor() : ZeroAddress], '参与当天挖矿', { value: parseEther('0.001'), minimumGas: 1_500_000n });
  },
  bind: () => { const target = sponsor(); if (target === ZeroAddress) throw new Error('请填写并确认推荐人。'); return contractTransaction('bindReferrer', [target], '绑定推荐人'); },
  process: () => contractTransaction('processLiquidity', [], '处理待加池资金', { minimumGas: 1_100_000n }),
  observe: async () => { await session(); await validate(address); await sendTransaction(await oracle.update.populateTransaction(), '更新参考价格观察'); await refresh(false); },
  claim: () => { if (!claimable.length) throw new Error('本页暂无可领取奖励。'); return contractTransaction('claim', [claimable], '领取已解锁奖励'); },
  previous: async () => { offset = Math.max(0, offset - 100); await refresh(); },
  next: async () => { offset += 100; await refresh(); },
  export: async () => {
    const blob = new Blob([JSON.stringify({ ...record, exportedAt: new Date().toISOString(), production: false }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cai-testnet-deployment.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
};
for (const [id, handler] of Object.entries(handlers)) $(id).addEventListener('click', () => action(handler));
$('manager').textContent = bundle.manager; $('router').append(explorerLink(bundle.network.router, bundle.network.router)); $('build').textContent = bundle.buildId;
$('mining-address').value = record.mining ?? ''; $('deployment-hash').value = record.pendingDeployment ?? record.deploymentHash ?? '';
status('测试网部署工具已就绪。请先连接手机钱包，再领取测试币或恢复部署。'); controls();
