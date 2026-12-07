import { CaiClient, same, errorMessage } from './client.js';
import { amount, short, date, weight, rowState } from './format.js';
import { getAddress, isAddress, ZeroAddress } from './vendor/ethers.min.js';
import { availableWallets } from '../../wallet.js';
import { sound } from '../../audio-controls.js';
import { periodRemaining, periodExpired } from '../../incense-clock.js';
import { setIncense } from '../../experience.js';
import { resolveDeployment } from './deployment.js';

const $ = id => document.getElementById(id);
const text = (id, value) => { $(id).textContent = value; };
const explorer = 'https://testnet.bscscan.com';
let client, snapshot, fresh = false, busy = false, refreshing = false, refreshAgain = false;
let page = 0, tab = 'all', walletCleanup = [], toastTimer, submittedHash;
let boundaryRequested;
let incenseClock, incenseCaption;
const incoming = new URL(location.href).searchParams.get('ref');
const incomingReferrer = incoming && isAddress(incoming) && !same(incoming, ZeroAddress) ? getAddress(incoming) : '';
const historyKey = 'cai:testnet:transactions:v1';
let history;
try { history = JSON.parse(localStorage.getItem(historyKey) || '[]').filter(item => /^0x[0-9a-f]{64}$/i.test(item.hash) && isAddress(item.account)).slice(0, 50); } catch { history = []; }

function link(label, url) {
  const a = document.createElement('a'); a.textContent = label; a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a;
}
function toast(message) {
  text('toast', message); $('toast').classList.add('show'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 6500);
}
function status(message, hash) {
  const node = $('transaction-status'); node.hidden = false; node.textContent = message;
  if (hash) node.append(' ', link('查看测试网交易', `${explorer}/tx/${hash}`));
}
function saveHistory(item) {
  const existing = history.find(row => row.hash === item.hash);
  if (existing) Object.assign(existing, item); else history.unshift(item);
  history = history.slice(0, 50);
  try { localStorage.setItem(historyKey, JSON.stringify(history)); } catch { /* History is optional; rewards always come from chain. */ }
  renderHistory();
}
const names = { participate: '点香招财', bindReferrer: '绑定推荐人', claim: '领取財', update: '更新价格参考', processLiquidity: '处理加池款' };
function renderHistory() {
  const list = $('transaction-history'); list.replaceChildren();
  const rows = history.filter(row => same(row.account, client?.account));
  if (!rows.length) { const li = document.createElement('li'); li.textContent = client?.account ? '尚无本机交易记录。链上奖励不受本机记录影响。' : '连接钱包后显示本机保存的交易记录。'; list.append(li); }
  for (const row of rows) {
    const li = document.createElement('li');
    li.append(`${names[row.method] || '交易'} · ${row.state === 'confirmed' ? '已确认' : row.state === 'failed' ? '执行失败' : row.state === 'replaced' ? '已替换' : '已提交，待核验'} · `, link(short(row.hash), `${explorer}/tx/${row.hash}`)); list.append(li);
  }
}
async function recoverHistory() {
  if (!client) return;
  for (const row of history.filter(item => item.state === 'pending').slice(0, 5)) {
    try {
      const receipt = await client.receipt(row.hash);
      if (receipt && same(receipt.from, row.account) && [client.deployment.mining, client.deployment.oracle].some(a => same(a, receipt.to)) && await receipt.confirmations() >= 2) saveHistory({ ...row, state: receipt.status === 1 ? 'confirmed' : 'failed' });
    } catch { /* A pending receipt can be retried; never fabricate a success. */ }
  }
}
function dialog({ title, paragraphs, extra, confirm = '确认', check }) {
  if ($('action-dialog').open) return Promise.resolve(false);
  return new Promise(resolve => {
    const el = $('action-dialog'); text('dialog-title', title); $('dialog-body').replaceChildren(); $('dialog-extra').replaceChildren();
    for (const value of paragraphs) { const p = document.createElement('p'); p.textContent = value; $('dialog-body').append(p); }
    if (extra) $('dialog-extra').append(extra);
    text('dialog-confirm', confirm); $('dialog-confirm').disabled = false;
    const form = el.querySelector('form');
    const submit = event => { if (event.submitter?.value === 'confirm' && check && !check()) event.preventDefault(); };
    form.addEventListener('submit', submit);
    el.addEventListener('close', () => { form.removeEventListener('submit', submit); resolve(el.returnValue === 'confirm'); }, { once: true });
    el.returnValue = ''; el.showModal();
  });
}
function referrerFields(required) {
  const container = document.createElement('div'), label = document.createElement('label'), input = document.createElement('input');
  label.htmlFor = 'referrer-input'; label.textContent = required ? '推荐人地址' : '推荐人地址（可选，留空不绑定）';
  input.id = 'referrer-input'; input.autocomplete = 'off'; input.spellcheck = false; input.placeholder = '0x…'; input.value = incomingReferrer;
  const agreement = document.createElement('label'), checkbox = document.createElement('input'), span = document.createElement('span');
  agreement.className = 'checkbox-label'; checkbox.type = 'checkbox'; checkbox.id = 'referrer-consent'; span.textContent = '我已确认推荐人地址，知道绑定后不能修改。';
  agreement.append(checkbox, span); container.append(label, input, agreement);
  function check() {
    const address = input.value.trim();
    if (!address && !required) return true;
    if (!isAddress(address) || same(address, ZeroAddress) || same(address, client.account)) { toast('请填写有效推荐人地址，不能填写自己或零地址。'); return false; }
    if (!checkbox.checked) { toast('请先勾选确认推荐人；也可以清空地址，不绑定参与。'); return false; }
    return true;
  }
  return { container, check, address: () => input.value.trim() ? getAddress(input.value.trim()) : ZeroAddress };
}
function snapshotExpired() {
  return periodExpired(snapshot) || Boolean(snapshot && snapshot.day !== null && boundaryRequested === `${snapshot.start}:${snapshot.day}`);
}
function writable() { return Boolean(client?.account && client.chainId === 97 && fresh && !busy && !snapshotExpired()); }
function renderIncense() {
  const user = snapshot?.account === client?.account ? snapshot?.user : null;
  const now = Date.now();
  if (snapshot) {
    const observed = snapshot.timestamp + Math.max(0, now - snapshot.loadedAt) / 1000;
    const continued = incenseClock ? incenseClock.seconds + Math.max(0, now - incenseClock.loadedAt) / 1000 : observed;
    incenseClock = { seconds: Math.max(observed, continued), loadedAt: now };
  }
  const burning = setIncense(user?.litAt || 0, incenseClock?.seconds ?? 0, !client?.account || Boolean(user?.incenseKnown));
  const caption = burning ? '清香已燃 · 静候財来' : '一日一份 · 步步生香';
  if (incenseCaption !== caption) { text('shrine-caption', caption); incenseCaption = caption; }
}
function renderControls() {
  const user = snapshot?.account === client?.account ? snapshot?.user : null;
  const expired = snapshotExpired();
  const allowed = writable(), permitted = snapshot && snapshot.phase > 0 && (snapshot.phase !== 1 || user?.whitelisted);
  $('connect-wallet').disabled = busy; text('wallet-label', client?.account ? short(client.account) : '连接钱包');
  $('switch-network').hidden = !client?.account || client.chainId === 97; $('switch-network').disabled = busy;
  $('participate-button').disabled = busy || Boolean(client?.account && (!allowed || !permitted || user?.participated));
  text('participate-label', busy ? '请等待交易处理' : !client?.account ? '连接钱包参与' : client.chainId !== 97 ? '请切换 BSC 测试网' : !fresh || expired ? '等待链上数据' : user?.participated ? '今日已点香' : !permitted ? snapshot?.phase === 0 ? '等待招财启动' : '当前仅限招财白名单' : '点香招财 · 0.001 tBNB');
  text('participation-note', expired ? '新的参与周期已开始，正在核验链上资格；历史奖励继续保留。' : user?.participated ? '今日一份资格已在链上记录；无需重复付款。' : '招财仅计参与当天，日终后锁定 30 天。固定 0.001 tBNB，Gas 另计。');
  renderIncense();
  $('claim-all').disabled = !allowed || !user || user.sums[2] === 0n;
  text('claim-helper', !client?.account ? '连接钱包后读取链上奖励' : '每笔最多领取 100 个参与日，剩余可继续领取。');
  $('bind-referrer').disabled = !allowed || !user || !same(user.referrer, ZeroAddress);
  $('copy-referral').disabled = !client?.account;
  $('observe-price').disabled = !allowed || !snapshot?.initialized;
  $('process-funds').disabled = !allowed || !snapshot?.initialized || snapshot.pending + snapshot.pairing === 0n;
  $('ledger-previous').disabled = refreshing || !user || user.page === 0;
  $('ledger-next').disabled = refreshing || !user || user.page + 1 >= user.pageCount;
  document.querySelectorAll('[data-claim-day]').forEach(button => { button.disabled = !allowed; });
}
function renderAccount() {
  const user = snapshot?.account === client?.account ? snapshot?.user : null;
  text('account-caption', client?.account ? `${short(client.account)}${user ? ` · ${amount(user.balance)} tBNB · ${amount(user.tokenBalance)} 財` : ' · 读取中'}` : '连接钱包，查看你的链上身份');
  for (const [id, value] of [['estimated-amount', user?.sums[0]], ['locked-amount', user?.sums[1]], ['claimable-amount', user?.sums[2]], ['claimed-amount', user?.sums[3]]]) text(id, amount(value));
  text('my-weight', user ? weight(user.weight) : '—');
  text('next-unlock', user?.nextUnlock ? date(user.nextUnlock) : '—');
  text('today-unlock', user?.participated ? date(snapshot.start + (snapshot.day + 31n) * snapshot.period) : '—');
  text('referral-count', user ? user.children.toString() : '—');
  text('referral-bonus', user ? `+${user.weight > 100n ? user.weight - 100n : 0n}%` : '—');
  text('referrer-value', user ? same(user.referrer, ZeroAddress) ? '未绑定（可补绑一次）' : short(user.referrer) : '尚未读取账户');
  $('referrer-value').title = user && !same(user.referrer, ZeroAddress) ? user.referrer : '';
  const url = new URL('./', location.href); url.search = ''; url.hash = '';
  if (client?.fast) url.searchParams.set('mining', client.deployment.mining);
  if (client?.account) url.searchParams.set('ref', client.account);
  $('referral-link').value = client?.account ? url.href : '';
  renderRows(); renderHistory(); renderControls();
}
function renderRows() {
  const user = snapshot?.account === client?.account ? snapshot?.user : null;
  const rows = user?.rows.filter(row => tab === 'all' || rowState(row, snapshot) === tab) ?? [];
  $('reward-rows').replaceChildren(); $('reward-empty').hidden = rows.length > 0;
  text('ledger-page', user ? `第 ${user.page + 1} / ${user.pageCount} 页 · 本页筛选 · 共 ${user.count} 日` : '每页 20 个参与日 · 本页筛选');
  for (const row of rows) {
    const state = rowState(row, snapshot), tr = document.createElement('tr');
    const participatedAt = date(snapshot.start + row.day * snapshot.period);
    const cells = [client.fast ? participatedAt : participatedAt.split(' ')[0], `${amount(row.reward)} 財`, date(row.unlock)];
    for (const value of cells) { const td = document.createElement('td'); td.textContent = value; tr.append(td); }
    tr.children[1].title = `${amount(row.reward, 18)} 財`;
    const td = document.createElement('td'), badge = document.createElement('span'); badge.className = `state-tag ${state}`;
    badge.textContent = { estimated: '今日预计', locked: '待解锁', claimable: '可领取', claimed: '已领取' }[state]; td.append(badge); tr.append(td);
    const action = document.createElement('td');
    if (state === 'claimable' && row.reward > 0n) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'text-button'; button.textContent = '领取'; button.dataset.claimDay = row.day.toString();
      button.addEventListener('click', () => claim([row.day])); action.append(button);
    } else action.textContent = '—';
    tr.append(action); $('reward-rows').append(tr);
  }
}
function renderSnapshot() {
  const s = snapshot;
  text('phase-label', ['准备中', '白名单招财', '大众招财 · 尚未交易', '已开放交易'][s.phase]);
  text('stat-addresses', s.participants.toString()); text('stat-weight', weight(s.totalWeight)); text('stat-emission', amount(s.budget));
  text('emission-note', s.day === null ? '首年规则额度 · 尚未启动' : `第 ${s.day + 1n} 个自然日 · 无人参与不增发`);
  const halving = s.day === null ? 0 : Math.min(4, Math.floor(Number(s.day) / 365));
  text('stat-halving', s.start === 0n ? '待安排' : halving === 4 ? '不再减半' : `${Math.ceil((Number(s.start) + (halving + 1) * 365 * Number(s.period) - s.timestamp) / Number(s.period))} ${client.fast ? '周期后' : '天后'}`);
  text('total-supply', `${amount(s.supply)} 財`); text('pending-bnb', `${amount(s.pending, 9)} tBNB`);
  text('initial-lp', s.holderLP > 0n ? `${amount(s.holderLP)} LP 在初始钱包` : '初始钱包无 LP，需查链上流转');
  text('subsequent-lp', `${amount(s.lpLocked, 9)} LP 已送销毁地址`);
  text('unique-addresses', s.unique.toString()); text('total-participations', s.participations.toString());
  text('total-received', `${amount(s.received, 9)} tBNB`); text('pairing-bnb', `${amount(s.pairing, 9)} tBNB`);
  text('pool-reserves', `${amount(s.nativeReserve, 9)} / ${amount(s.tokenReserve)}`);
  text('network-claimed', `${amount(s.claimed)} 財`); text('network-locked', `${amount(s.bounds[0])} 財`); text('network-unlocked', `${amount(s.bounds[1])} 財`);
  renderAccount(); renderCountdown();
}
function renderCountdown() {
  renderIncense();
  if (!snapshot) return;
  if (snapshot.day === null) { text('countdown', snapshot.start ? `${date(snapshot.start)} 北京时间启动` : '尚未安排启动'); return; }
  const seconds = snapshotExpired() ? 0 : periodRemaining(snapshot);
  text('countdown', `距北京时间日终 ${Math.floor(seconds / 3600)}时${Math.floor(seconds % 3600 / 60)}分${seconds % 60}秒`);
  if (seconds === 0) {
    renderControls();
    const key = `${snapshot.start}:${snapshot.day}`;
    if (boundaryRequested !== key) { boundaryRequested = key; void refresh(); }
  }
}
async function refresh() {
  if (!client) return;
  if (refreshing) { refreshAgain = true; return; }
  refreshing = true; const version = client.version;
  $('refresh-chain').disabled = true;
  try {
    const result = await client.load(page, partial => {
      if (version !== client.version) return;
      // Keep a verified flame visible while refreshing the same account. A new
      // account or first visit shows the explicit timestamp-verification state.
      if (snapshot?.account === partial.account && snapshot?.user?.incenseKnown) {
        partial.user.litAt = snapshot.user.litAt; partial.user.incenseKnown = true;
      }
      snapshot = partial; fresh = true; renderSnapshot();
    }); if (version !== client.version) return;
    snapshot = result; fresh = true; page = result.user?.page ?? 0;
    text('data-status', `已核验 BSC 测试网 · 区块 ${result.block} · ${date(result.timestamp)} 北京时间`);
    $('data-status').parentElement.dataset.error = 'false'; renderSnapshot();
  } catch (error) {
    if (version !== client.version) return;
    fresh = false; text('data-status', `数据更新失败${snapshot ? '，下方为上次读取结果' : ''}：${errorMessage(error)}`); $('data-status').parentElement.dataset.error = 'true'; renderControls();
  } finally {
    refreshing = false; $('refresh-chain').disabled = false; renderControls();
    if (refreshAgain) { refreshAgain = false; void refresh(); }
  }
}
function resetAccount() {
  walletCleanup.forEach(fn => fn()); walletCleanup = []; client.clearWallet(); page = 0; fresh = false;
  if ($('action-dialog').open) $('action-dialog').close('cancel');
  $('celebration').classList.remove('show'); renderAccount();
}
async function connect(provider) {
  try {
    if (!client) throw new Error('合约配置尚未读取完成。');
    if (!provider) {
      const wallets = availableWallets();
      if (!wallets.length && window.okxwallet?.request) wallets.push({ name: 'OKX Wallet', provider: window.okxwallet });
      if (!wallets.length) throw new Error('请在手机钱包的“发现 / DApp”内置浏览器打开本网址，再连接钱包。');
      let choice = 0;
      if (wallets.length > 1) {
        const select = document.createElement('select'); for (const [index, wallet] of wallets.entries()) { const option = document.createElement('option'); option.value = index; option.textContent = wallet.name; select.append(option); }
        if (!await dialog({ title: '选择钱包', paragraphs: ['选择你要使用的已安装钱包。'], extra: select })) return;
        choice = Number(select.value);
      }
      provider = wallets[choice].provider;
    }
    resetAccount(); await client.connect(provider);
    const changed = () => { resetAccount(); toast('钱包账户或网络已变化，请重新连接。'); void refresh(); };
    for (const event of ['accountsChanged', 'chainChanged', 'disconnect']) { provider.on?.(event, changed); walletCleanup.push(() => provider.removeListener?.(event, changed)); }
    renderAccount(); await refresh();
  } catch (error) { toast(errorMessage(error)); renderControls(); }
}
async function switchNetwork() {
  const provider = client?.wallet; if (!provider || busy) return;
  try {
    try { await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x61' }] }); }
    catch (error) {
      if (error.code !== 4902) throw error;
      await provider.request({ method: 'wallet_addEthereumChain', params: [{ chainId: '0x61', chainName: 'BNB Smart Chain Testnet', nativeCurrency: { name: 'Test BNB', symbol: 'tBNB', decimals: 18 }, rpcUrls: client.deployment.rpcUrls, blockExplorerUrls: [explorer] }] });
    }
    await connect(provider);
  } catch (error) { toast(errorMessage(error)); }
}
async function perform(method, args) {
  if (!writable()) { toast('请连接测试网钱包并等待数据更新。'); return; }
  busy = true; submittedHash = null; renderControls(); status('正在核验测试网合约和钱包…');
  try {
    const result = await client.send(method, args, event => {
      if (event.state === 'estimating') status('正在检查交易能否执行并估算 Gas…');
      if (event.state === 'signing') status(`请在手机钱包确认${names[method]}。${method === 'participate' ? '金额 0.001 tBNB，' : ''}Gas 另计。`);
      if (event.state === 'submitted') { submittedHash = event.hash; saveHistory({ hash: event.hash, account: event.account, method, state: 'pending' }); status('交易已提交，等待 2 个区块确认…', event.hash); }
    });
    if (submittedHash !== result.receipt.hash) saveHistory({ hash: submittedHash, account: result.account, method, state: 'replaced' });
    saveHistory({ hash: result.receipt.hash, account: result.account, method, state: 'confirmed' });
    const participation = result.events.some(event => event.name === 'Participation' && event.args.newShare && same(event.args.account, result.account));
    const rewards = result.events.filter(event => event.name === 'RewardClaimed' && same(event.args.account, result.account)).reduce((sum, event) => sum + event.args.amount, 0n);
    const deferred = result.events.some(event => event.name === 'ProcessingDeferred');
    const message = rewards > 0n ? `已领取 ${amount(rewards)} 財。恭喜发财！` : participation ? `今日一份资格已记录。${deferred ? '资金待后续处理，不影响资格。' : ''}` : method === 'processLiquidity' && deferred ? '本次加池暂缓，资金仍在合约中，可稍后重试。' : `${names[method]}交易已确认。`;
    status(result.sameSession ? message : `${short(result.account)} 的交易已确认，请重新连接对应钱包查看。`, result.receipt.hash);
    if (result.sameSession) {
      if (participation) void sound.playEffect('incense');
      if (rewards > 0n) { text('celebration', '恭喜发财'); $('celebration').classList.remove('show'); void $('celebration').offsetWidth; $('celebration').classList.add('show'); void sound.playEffect('fortune'); }
      toast(message);
    }
    await refresh();
  } catch (error) {
    const message = submittedHash ? `交易已提交，当前确认未完成：${errorMessage(error)}。请核对交易记录后再操作。` : errorMessage(error);
    status(message, submittedHash); toast(message); await recoverHistory(); await refresh();
  } finally { busy = false; renderControls(); }
}
async function participate() {
  if (!client?.account) { await connect(); return; }
  if (!writable()) return;
  const version = client.version;
  const fields = same(snapshot.user.referrer, ZeroAddress) ? referrerFields(false) : null;
  const yes = await dialog({ title: '点香招财 · 当日招财', paragraphs: ['向已核验测试网招财合约转入 0.001 tBNB，Gas 另计。每地址每天最多一份。', '当日奖励随有效权重变化，日终确定，再锁定 30 天。参与款用于买币加池，不是可赎回本金。'], extra: fields?.container, confirm: '确认，打开钱包', check: fields?.check });
  if (yes && version === client.version) await perform('participate', [fields?.address() ?? ZeroAddress]);
}
async function bind() {
  if (!writable()) return;
  const version = client.version, fields = referrerFields(true);
  if (await dialog({ title: '绑定一次性推荐关系', paragraphs: ['绑定当天生效，不追溯已结束日期。双方当天均有效参与才各增加 5% 权重。绑定后不能修改。'], extra: fields.container, check: fields.check, confirm: '确认绑定' }) && version === client.version) await perform('bindReferrer', [fields.address()]);
}
async function claim(days) {
  if (!writable()) return;
  const version = client.version;
  if (!await dialog({ title: '领取已解锁的財', paragraphs: [days ? '领取该参与日全部奖励，直接铸造到当前钱包。' : '从最早的未领取奖励开始，每笔最多领取 100 个参与日。剩余已解锁奖励可继续领取。', '只支付测试网 Gas，不需要授权代币或额外付款。'], confirm: '确认领取' }) || version !== client.version) return;
  try {
    busy = true; renderControls();
    const selected = days ?? await client.claimBatch((done, total) => status(`正在核验可领取日期：${done} / ${total}`));
    busy = false;
    if (version !== client.version) return;
    if (!selected.length) { toast('暂无已解锁且未领取的奖励。'); await refresh(); return; }
    await perform('claim', [selected]);
  } catch (error) { toast(errorMessage(error)); } finally { busy = false; renderControls(); }
}
async function fundAction(method) {
  if (!writable()) return;
  const version = client.version;
  const paragraphs = method === 'update' ? ['更新链上价格观察需要测试网 Gas。形成可用参考价至少需要 30 分钟观察；长时间没有更新可能需要重新开始观察。'] : ['尝试将待处理参与款买币加池，支付测试网 Gas。受阈值、限额、价格参考和滑点检查约束，一笔可能只处理部分或暂缓，余款继续保存在合约中。'];
  if (await dialog({ title: names[method], paragraphs }) && version === client.version) await perform(method, []);
}
$('connect-wallet').addEventListener('click', () => { if (!busy) void connect(); });
$('switch-network').addEventListener('click', switchNetwork);
$('participate-button').addEventListener('click', participate);
$('bind-referrer').addEventListener('click', bind);
$('claim-all').addEventListener('click', () => claim());
$('observe-price').addEventListener('click', () => fundAction('update'));
$('process-funds').addEventListener('click', () => fundAction('processLiquidity'));
$('refresh-chain').addEventListener('click', () => { void refresh(); void recoverHistory(); });
$('copy-referral').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('referral-link').value); toast('推荐链接已复制。'); } catch { $('referral-link').select(); toast('请长按或手动复制推荐链接。'); } });
$('ledger-previous').addEventListener('click', () => { page--; void refresh(); });
$('ledger-next').addEventListener('click', () => { page++; void refresh(); });
document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => {
  tab = button.dataset.tab;
  document.querySelectorAll('[data-tab]').forEach(item => { item.classList.toggle('active', item === button); item.setAttribute('aria-pressed', String(item === button)); }); renderRows(); renderControls();
}));
document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderCountdown(); void refresh(); } });
setInterval(() => { if (!document.hidden) void refresh(); }, 15000);
setInterval(renderCountdown, 1000);
text('year', new Date().getFullYear()); renderAccount();
try {
  const [bundle, manifest] = await Promise.all(['../bundle.json', './deployment.json'].map(async url => { const response = await fetch(url); if (!response.ok) throw new Error('测试网配置加载失败，请刷新。'); return response.json(); }));
  const deployment = await resolveDeployment(bundle, manifest);
  client = new CaiClient(bundle, deployment);
  for (const [name, key] of [['招财合约', 'mining'], ['財代币', 'token'], ['流动性池', 'pair']]) $('contract-links').append(link(name, `${explorer}/address/${deployment[key]}`));
  await refresh();
  if (client.fast && fresh) { try { localStorage.setItem('cai-fast-dapp-address-v1', deployment.mining); } catch {} }
  void recoverHistory();
} catch (error) { text('data-status', errorMessage(error)); $('data-status').parentElement.dataset.error = 'true'; }
