import { BrowserProvider, Contract, ContractFactory, getAddress, getCreateAddress, formatEther, keccak256 } from './vendor/ethers.min.js';
import { CHAIN_ID, CHAIN_HEX, MANAGER, same, requireMainnet, requireBundle, requireDeploymentTransaction, requireMatchingRuntime } from './safety.js';

const $ = id => document.getElementById(id);
const storageKey = 'cai-mainnet-deployment-v1';
let bundle, deployData, wallet, provider, account, generation = 0, busy = false, checked, record = {};
function readRecord(raw) {
  const value = JSON.parse(raw || '{}');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('部署记录格式不正确。');
  return value;
}
try { record = readRecord(localStorage.getItem(storageKey)); } catch { record = { storageError: true }; }
const hex = n => `0x${BigInt(n).toString(16)}`;
const status = (text, error = false) => { $('status').textContent = text; $('status').classList.toggle('error', error); };
function link(label, value, kind = 'address') {
  const a = document.createElement('a'); a.href = `https://bscscan.com/${kind}/${value}`;
  a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = label; return a;
}
function log(text, hash) {
  const li = document.createElement('li'); li.textContent = `${new Date().toLocaleTimeString()} · ${text} `;
  if (hash) li.append(link('查看主网交易', hash, 'tx')); $('log').prepend(li);
}
function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify(record)); }
  catch { throw new Error('浏览器无法保存部署记录，已暂停操作。请允许本站使用本地存储后再试。'); }
}
function saveAfterSubmission() {
  try { persist(); } catch { log('浏览器未能保存记录，请保存下方交易哈希并下载部署记录。', record.pending?.hash ?? record.deploymentHash); }
}
function render() {
  const ready = !!provider && !!account && !busy;
  $('connect').disabled = !bundle || busy; $('switch').disabled = !bundle || busy;
  $('refresh').disabled = !ready; $('recover').disabled = !ready;
  $('preflight').disabled = !ready || !same(account, MANAGER) || !!record.pending || !!record.mining || !!record.storageError;
  $('deploy').disabled = $('preflight').disabled || !checked?.canPay;
  $('export').disabled = busy || !(record.pending || record.mining);
  $('pending-note').hidden = !record.pending;
  if (record.pending) $('pending-note').textContent = `已有部署请求，已暂停再次部署。${record.pending.hash ? '请用下方交易哈希检查确认结果。' : '尚未取得交易哈希；请先在钱包检查这次签名是否已提交，再粘贴交易哈希恢复。'} 预计合约地址：${record.pending.expectedAddress}`;
}
function friendly(error) {
  if (error.code === 4001 || error.code === 'ACTION_REJECTED') return '你取消了钱包确认，未提交新的部署交易。';
  return error.shortMessage || error.message || '操作失败，请刷新状态后重试。';
}
async function action(fn) {
  if (busy) return; busy = true; render();
  try { await fn(); } catch (error) { status(friendly(error), true); log(friendly(error)); }
  finally { busy = false; render(); }
}
async function session(ownerOnly = false, version = generation) {
  if (!provider || !account || !wallet) throw new Error('请先连接手机钱包。');
  await requireMainnet(wallet);
  const accounts = await wallet.request({ method: 'eth_accounts' });
  if (version !== generation || !same(accounts[0], account)) throw new Error('钱包账户或网络已变化，请重新连接。');
  if (ownerOnly && !same(account, MANAGER)) throw new Error('部署需要切换到指定管理钱包。');
}
async function dependencies() {
  const version = generation; await session(false, version);
  await Promise.all(bundle.dependencies.map(async item => {
    if (keccak256(await provider.getCode(item.address)) !== item.codeHash) throw new Error('PancakeSwap 主网依赖代码核验失败。');
  }));
  const router = new Contract(bundle.network.router, ['function factory() view returns(address)', 'function WETH() view returns(address)'], provider);
  if (!same(await router.factory(), bundle.network.factory) || !same(await router.WETH(), bundle.network.wrappedNative)) throw new Error('主网路由关联不匹配。');
  await session(false, version);
}
function adoptionGuard() {
  // Another tab may have submitted after this tab was opened.
  const saved = readRecord(localStorage.getItem(storageKey));
  if (saved.pending || saved.mining || saved.storageError) { record = saved; render(); throw new Error('已有部署记录，请先核验交易并恢复，避免重复部署。'); }
  if (record.pending || record.mining || record.storageError) throw new Error('已有部署记录或无法读取记录，请先核验交易并恢复。');
}
async function preflight() {
  checked = undefined; const version = generation;
  await session(true, version); adoptionGuard(); await dependencies();
  status('正在只读核对主网依赖、余额及部署费用…');
  const tx = { from: account, chainId: CHAIN_HEX, value: '0x0', data: deployData };
  requireDeploymentTransaction(tx, deployData);
  const [gas, gasPrice, balance, latestNonce, pendingNonce, block] = await Promise.all([
    provider.send('eth_estimateGas', [tx]).catch(() => { throw new Error('节点未能完成部署费用估算，未发送交易。请检查主网连接及 BNB 余额后重试。'); }), provider.send('eth_gasPrice', []), provider.getBalance(account),
    provider.send('eth_getTransactionCount', [account, 'latest']), provider.send('eth_getTransactionCount', [account, 'pending']), provider.getBlock('latest'),
  ]);
  await session(true, version); adoptionGuard();
  if (BigInt(pendingNonce) !== BigInt(latestNonce)) throw new Error('管理钱包还有待确认交易，请先在钱包处理，再检查部署费用。');
  const limit = (BigInt(gas) * 125n + 99n) / 100n;
  if (limit > block.gasLimit || BigInt(gasPrice) <= 0n) throw new Error('节点返回的 Gas 数据不适合部署，请稍后重试。');
  const budget = limit * BigInt(gasPrice);
  checked = { tx: { ...tx, nonce: pendingNonce, gas: hex(limit), gasPrice }, budget, canPay: balance >= budget, block: block.number, version };
  $('balance').textContent = `${formatEther(balance)} BNB`;
  $('fee').textContent = `${formatEther(BigInt(gas) * BigInt(gasPrice))} BNB`;
  $('budget').textContent = `${formatEther(budget)} BNB`;
  $('funding').textContent = checked.canPay ? '当前余额可覆盖这笔部署的 Gas 预算。点击部署后，由手机钱包确认。' : `主网 BNB 不足，按当前预算还差 ${formatEther(budget - balance)} BNB。补充 BNB 后点击「检查部署费用」，不需要重新准备合约。`;
  status(checked.canPay ? '正式版和主网配置已核验，可以由指定钱包签名部署。' : '检查完成，等待补充主网 BNB；没有发起交易。');
  return checked;
}
async function validate(address) {
  const version = generation; await session(false, version); await dependencies();
  const mining = new Contract(address, bundle.contracts.CaiMining.abi, provider);
  requireMatchingRuntime(await provider.getCode(address), bundle.contracts.CaiMining);
  const [owner, lp, router, wrapped, tokenAddress, oracleAddress, pair, day, lock] = await Promise.all([
    mining.owner(), mining.initialLPHolder(), mining.router(), mining.wrappedNative(), mining.token(), mining.oracle(), mining.pair(), mining.DAY(), mining.LOCK_DAYS(),
  ]);
  if (!same(owner, MANAGER) || !same(lp, MANAGER) || !same(router, bundle.network.router) || !same(wrapped, bundle.network.wrappedNative) || day !== 86400n || lock !== 30n) throw new Error('合约管理地址、主网配置或正式时间参数不匹配。');
  const token = new Contract(tokenAddress, bundle.contracts.CaiToken.abi, provider);
  const oracle = new Contract(oracleAddress, bundle.contracts.CaiTwapOracle.abi, provider);
  requireMatchingRuntime(await provider.getCode(tokenAddress), bundle.contracts.CaiToken);
  requireMatchingRuntime(await provider.getCode(oracleAddress), bundle.contracts.CaiTwapOracle);
  const factory = new Contract(bundle.network.factory, ['function getPair(address,address) view returns(address)'], provider);
  const [controller, tokenPair, oraclePair, factoryPair, phase, startAt, initialized, supply] = await Promise.all([
    token.controller(), token.pair(), oracle.pair(), factory.getPair(tokenAddress, wrapped), mining.phase(), mining.startAt(), mining.poolInitialized(), token.totalSupply(),
  ]);
  if (!same(controller, address) || !same(tokenPair, pair) || !same(oraclePair, pair) || !same(factoryPair, pair)) throw new Error('代币、价格参考及主池关联核验失败。');
  for (const [d, value] of [[0, 10000n], [365, 5000n], [730, 2500n], [1095, 1250n], [1460, 625n], [1825, 625n]]) {
    if (await mining.rewardBudget(d) !== value * 10n ** 18n) throw new Error('正式版减半参数不匹配。');
  }
  await session(false, version);
  $('chain-state').textContent = `当前阶段：${['准备中', '白名单挖矿', '大众挖矿 · 未开盘', '已开放交易'][Number(phase)]}；${initialized ? '已建池' : '尚未建池'}；${startAt ? '已设置挖矿启动时间' : '未设置挖矿启动时间'}；已铸造 ${formatEther(supply)} 財。`;
  const addresses = { mining: getAddress(address), token: tokenAddress, oracle: oracleAddress, pair };
  $('deployment-links').replaceChildren();
  const labels = { mining: '挖矿合约', token: '財代币', oracle: '价格参考', pair: 'PancakeSwap V2 池' };
  for (const [key, value] of Object.entries(addresses)) { const p = document.createElement('p'); p.append(link(`${labels[key]}：${value}`, value)); $('deployment-links').append(p); }
  return addresses;
}
async function recover(hash = $('deployment-hash').value.trim()) {
  const version = generation; await session(false, version);
  if (!/^0x[\da-fA-F]{64}$/.test(hash)) throw new Error('请输入完整的主网交易哈希。');
  const [tx, receipt] = await Promise.all([provider.getTransaction(hash), provider.getTransactionReceipt(hash)]);
  if (!tx || !receipt) throw new Error('尚未查到已确认的主网交易；请检查钱包记录，稍后恢复。');
  await session(false, version);
  if ((await provider.getBlockNumber()) < receipt.blockNumber + 1) throw new Error('已打包，正在等待第二个区块确认，请稍后恢复。');
  if (record.pending && same(tx.from, MANAGER) && tx.nonce === record.pending.nonce && (receipt.status === 0 || tx.to != null)) {
    record.lastUnsuccessfulHash = hash; delete record.pending; saveAfterSubmission();
    throw new Error('原部署请求已失败或被同序号交易替换，未确认部署；请核对钱包记录后重新检查费用。');
  }
  if (receipt.status !== 1 || !receipt.contractAddress) throw new Error('这笔交易没有成功部署合约。');
  requireDeploymentTransaction(tx, deployData);
  if (!same(receipt.contractAddress, getCreateAddress({ from: MANAGER, nonce: tx.nonce }))) throw new Error('部署地址与管理钱包交易序号不一致。');
  if (record.mining && !same(record.mining, receipt.contractAddress)) throw new Error('这不是本机已登记的合约，已保留原记录；请核对交易哈希。');
  if (record.pending && tx.nonce !== record.pending.nonce) throw new Error('这不是当前待确认的部署，请先处理原交易。');
  const addresses = await validate(receipt.contractAddress);
  record = { chainId: CHAIN_ID, manager: MANAGER, reserveWallet: MANAGER, initialLPHolder: MANAGER, router: bundle.network.router,
    buildId: bundle.buildId, ...addresses, deploymentHash: hash, deploymentBlock: receipt.blockNumber, deploymentNonce: tx.nonce,
    gasUsed: receipt.gasUsed.toString(), verifiedAt: new Date().toISOString(), independentAuditCompleted: false };
  saveAfterSubmission(); checked = undefined; $('deployment-hash').value = hash;
  log('正式合约部署和参数核验通过', hash); status('主网部署已确认并核验。请下载部署记录；建池、启动挖矿和开盘是后续独立操作。');
}
async function deploy() {
  const result = await preflight();
  if (!result.canPay) throw new Error('主网 BNB 余额不足，未向钱包发送部署交易。');
  await session(true, result.version); adoptionGuard();
  requireDeploymentTransaction(result.tx, deployData);
  record = { chainId: CHAIN_ID, manager: MANAGER, buildId: bundle.buildId, pending: {
    nonce: Number(BigInt(result.tx.nonce)), expectedAddress: getCreateAddress({ from: MANAGER, nonce: BigInt(result.tx.nonce) }),
    requestedAt: new Date().toISOString(), checkedBlock: result.block, deploymentDataHash: keccak256(deployData),
  } };
  // Save before opening the wallet. A lost response must not silently permit a duplicate deployment.
  persist(); render(); status('请在手机钱包确认：BSC 主网部署，转账金额 0 BNB，只支付 Gas。');
  let hash;
  try { hash = await wallet.request({ method: 'eth_sendTransaction', params: [result.tx] }); }
  catch (error) {
    if (error.code === 4001 || error.code === 'ACTION_REJECTED') { record = {}; persist(); }
    throw error;
  }
  if (!/^0x[\da-fA-F]{64}$/.test(hash)) throw new Error('钱包没有返回有效交易哈希。请先在钱包检查交易，避免重复部署。');
  record.pending.hash = hash; $('deployment-hash').value = hash; saveAfterSubmission(); log('部署已提交，等待主网确认', hash); render();
  status('部署已提交，正在等待两次区块确认。关闭页面后可用交易哈希恢复。');
  for (let attempt = 0; attempt < 30; attempt++) {
    await session(false, result.version);
    const receipt = await provider.getTransactionReceipt(hash);
    if (receipt && (await provider.getBlockNumber()) >= receipt.blockNumber + 1) return recover(hash);
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  status('暂未取得足够确认，请稍后点击「核验交易并恢复」。已保留部署请求，不会重复发送。');
}
function walletChanged() {
  generation++; checked = undefined; provider?.destroy(); provider = undefined; account = undefined;
  $('account').textContent = '账户或网络已变化'; $('network').textContent = '请重新连接'; $('balance').textContent = '—';
  $('fee').textContent = '需要重新检查'; $('budget').textContent = '—';
  status('钱包账户或网络已变化，请重新连接。'); render();
}
async function refresh() {
  const version = generation; await session(false, version);
  const balance = await provider.getBalance(account); await session(false, version);
  checked = undefined; $('balance').textContent = `${formatEther(balance)} BNB`;
  if (record.deploymentHash) await recover(record.deploymentHash);
  else if (record.pending?.hash) await recover(record.pending.hash);
  else status(record.pending ? '已有部署请求，请从钱包复制交易哈希恢复。' : '钱包已连接主网。可以检查部署费用，或恢复已有交易。');
}
function selectWallet() {
  const selected = window.ethereum ?? window.okxwallet;
  if (!selected?.request) throw new Error('没有检测到钱包，请在手机钱包的「浏览器 / DApp」中打开本页。');
  return selected;
}
async function connect() {
  wallet = selectWallet(); const accounts = await wallet.request({ method: 'eth_requestAccounts' });
  await requireMainnet(wallet);
  if (!accounts[0]) throw new Error('钱包尚未授权账户。');
  generation++; provider?.destroy(); provider = new BrowserProvider(wallet, undefined, { cacheTimeout: -1 });
  account = getAddress(accounts[0]);
  wallet.removeListener?.('accountsChanged', walletChanged); wallet.removeListener?.('chainChanged', walletChanged);
  wallet.on?.('accountsChanged', walletChanged); wallet.on?.('chainChanged', walletChanged);
  $('account').textContent = account; $('network').textContent = 'BSC 主网 · 56';
  $('wallet-help').textContent = same(account, MANAGER) ? '当前为指定管理钱包。补充主网 BNB 后可检查费用并签名。' : '当前账户可以核验记录；部署必须切换到上方指定管理钱包。';
  await dependencies(); await refresh();
}
async function switchNetwork() {
  const selected = selectWallet();
  try { await selected.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN_HEX }] }); }
  catch (error) {
    if (error.code !== 4902) throw error;
    await selected.request({ method: 'wallet_addEthereumChain', params: [{ chainId: CHAIN_HEX, chainName: bundle.network.name,
      nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 }, rpcUrls: [bundle.network.rpcUrl], blockExplorerUrls: [bundle.network.explorer] }] });
    await selected.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN_HEX }] });
  }
  await connect();
}
function exportRecord() {
  const blob = new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = 'cai-mainnet-deployment.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
try {
  const response = await fetch('bundle.json', { cache: 'no-cache' }); if (!response.ok) throw new Error('无法加载正式版，请刷新页面。');
  bundle = await response.json(); requireBundle(bundle, keccak256);
  deployData = (await new ContractFactory(bundle.contracts.CaiMining.abi, bundle.contracts.CaiMining.bytecode)
    .getDeployTransaction(MANAGER, MANAGER, MANAGER, bundle.network.router)).data;
  if (keccak256(deployData) !== bundle.release.deploymentDataHash) throw new Error('部署参数与已核对版本不一致。');
  $('manager').textContent = MANAGER; $('router').textContent = bundle.network.router; $('build').textContent = bundle.buildId; $('compiler').textContent = bundle.contracts.CaiMining.compiler;
  $('deployment-hash').value = record.pending?.hash ?? record.deploymentHash ?? '';
  if (record.buildId && record.buildId !== bundle.buildId) throw new Error('本机保存的是另一版本的部署，请保留原记录并核对。');
  const handlers = { connect, switch: switchNetwork, refresh, preflight, deploy, recover: () => recover(), export: exportRecord };
  for (const [id, fn] of Object.entries(handlers)) $(id).addEventListener('click', () => action(fn));
  window.addEventListener('storage', event => {
    if (event.key !== storageKey || busy) return;
    try { record = readRecord(event.newValue); } catch { record = { storageError: true }; }
    checked = undefined; render();
  });
  status(record.storageError ? '无法读取本机部署记录。请从钱包复制已有交易哈希恢复，避免重复部署。' : '正式版已加载。连接手机钱包后检查主网部署费用。', !!record.storageError); render();
} catch (error) { bundle = undefined; status(friendly(error), true); render(); }
