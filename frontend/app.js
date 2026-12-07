import { CONFIG } from './config.js';
import { UNIT, DAY_MS, DEMO_ADDRESS, DEMO_REFERRER, beijingDay, dayStart, unlockAt, dateLabel, formatUnits, shortAddress, createDemo, demoTotals, claimDemoRows, normalizeError } from './core.js';
import { availableWallets, connectReadonly, validateAddress, checksumAddress } from './wallet.js';
import { sound } from './audio-controls.js';
import { setIncense } from './experience.js';

const $ = id => document.getElementById(id);
let demo = false;
let state = createDemo();
let wallet = null;
let tab = 'all';
let busy = false;
let toastTimer;
let walletCleanups = [];
const incoming = new URL(location.href).searchParams.get('ref');
const incomingReferrer = incoming && validateAddress(incoming) && !/^0x0{40}$/i.test(incoming) ? checksumAddress(incoming) : null;

function toast(message) {
  $('toast').textContent = message; $('toast').classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 4200);
}
function text(id, value) { $(id).textContent = value; }
function dialog({title, paragraphs, extra, confirm = '确认', check}) {
  return new Promise(resolve => {
    const el = $('action-dialog');
    text('dialog-title', title); $('dialog-body').replaceChildren(); $('dialog-extra').replaceChildren();
    for (const paragraph of paragraphs) { const p = document.createElement('p'); p.textContent = paragraph; $('dialog-body').append(p); }
    if (extra) $('dialog-extra').append(extra);
    text('dialog-confirm', confirm); $('dialog-confirm').disabled = false;
    const form = el.querySelector('form');
    function submit(event) { if (event.submitter?.value === 'confirm' && check && !check()) event.preventDefault(); }
    function close() { form.removeEventListener('submit', submit); resolve(el.returnValue === 'confirm'); }
    form.addEventListener('submit', submit); el.addEventListener('close', close, {once:true}); el.returnValue = ''; el.showModal();
  });
}
async function enableDemo() {
  if (busy) return;
  if (demo) { demo = false; render(); toast('已退出演示，恢复未部署状态。'); return; }
  const confirmed = await dialog({title:'体验財的日常', paragraphs:['这是本地交互演示。页面中的地址数量、奖励和资金数据均为示例，不代表真实资产。','演示不会发起转账、签名或授权，也不会扣除 BNB。演示中的参与和领取不会保存为链上记录。'],confirm:'进入演示'});
  if (confirmed) { demo = true; state = createDemo(); tab = 'all'; render(); toast('已进入本地演示，可以体验点香招财和领取。'); }
}
function renderLedger() {
  $('reward-rows').replaceChildren();
  let rows = [];
  if (demo) {
    const totals = demoTotals(state);
    rows = tab === 'all' ? state.rows : tab === 'claimable' ? totals.eligible : tab === 'locked' ? totals.locked : totals.claimed;
    rows = [...rows].sort((a,b) => b.day-a.day);
  }
  $('reward-empty').hidden = rows.length > 0;
  if (demo && !rows.length) { $('reward-empty').querySelector('p').textContent = '这个分类暂时没有奖励'; $('reward-empty').querySelector('small').textContent = '可切换其他分类查看演示记录。'; }
  if (!demo) { $('reward-empty').querySelector('p').textContent = '你的每一份参与，都会在这里留下记录'; $('reward-empty').querySelector('small').textContent = '合约接入后显示真实数据，也可先开启演示体验。'; }
  for (const row of rows) {
    const available = !row.claimed && unlockAt(row.day) <= Date.now();
    const tr = document.createElement('tr');
    for (const value of [dateLabel(row.day),formatUnits(row.reward,6)+' 財',dateLabel(row.day+31)+' 00:00']) { const td=document.createElement('td');td.textContent=value;if(value.includes('財'))td.title=formatUnits(row.reward,18)+' 財';tr.append(td); }
    const status=document.createElement('td'); const badge=document.createElement('span');badge.className='state-tag '+(row.claimed?'claimed':available?'available':'');badge.textContent=row.claimed?'已领取':available?'可领取':'待解锁';status.append(badge);tr.append(status);
    const action=document.createElement('td');const button=document.createElement('button');button.type='button';button.className='text-button';button.textContent=row.claimed?'已完成':'领取';button.disabled=!available||busy;button.addEventListener('click',()=>claim([row.day]));action.append(button);tr.append(action);$('reward-rows').append(tr);
  }
  document.querySelectorAll('[data-tab]').forEach(button=>{const active=button.dataset.tab===tab;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
}
function render() {
  const totals=demo?demoTotals(state):null;
  document.querySelectorAll('.demo-mark').forEach(el=>el.hidden=!demo);
  text('demo-toggle',demo?'退出演示':'体验演示');
  $('demo-toggle').disabled=busy;
  text('wallet-label',wallet?shortAddress(wallet.account):'连接钱包');
  text('phase-label',demo?'大众招财期 · 演示':'等待合约部署');
  text('stat-addresses',demo?totals.activeAddresses.toLocaleString('en-US'):'—');
  text('stat-weight',demo?(totals.totalWeight/100).toFixed(2):'—');
  text('stat-halving',demo?'320 天':'待启动');
  text('emission-note',demo?'演示第一年 · 每日分配上限':'首年规则额度 · 尚未启动');
  text('claimable-amount',demo?formatUnits(totals.claimable):'—');
  text('locked-amount',demo?formatUnits(totals.lockedAmount):'—');
  text('claimed-amount',demo?formatUnits(totals.claimedAmount)+' 財':'—');
  text('estimated-amount',demo?formatUnits(totals.todayReward):'—');
  text('my-weight',demo?(totals.weight/100).toFixed(2):'—');
  text('today-unlock',demo&&state.participated?dateLabel(state.day+31):'—');
  const next=demo?[...totals.locked].sort((a,b)=>a.day-b.day)[0]:null;
  text('next-unlock',next?dateLabel(next.day+31):'—');
  text('claim-helper',demo?'本地演示 · 不铸造实际代币':'尚未接入已部署合约');
  $('claim-all').disabled=!demo||totals?.claimable===0n||busy;
  $('participate-button').disabled=busy||(demo&&state.participated);
  text('participate-label',demo?(state.participated?'今日已点香':'演示点香招财 · 0.001 BNB'):'开启演示体验');
  text('participation-note',demo?(state.participated?'本地演示已记录。每天最多一份，重复付款不增加份额。':'本地演示，不扣 BNB。正式参与金额固定，Gas 另计。'):'演示不调用钱包，不扣 BNB，也不产生真实奖励。');
  renderIncense();
  text('account-caption',demo?'以下均为本地演示奖励':wallet?(wallet.chainId===56?'已连接 BNB Chain · 余额 '+formatUnits(wallet.balance??0n,5)+' BNB':'当前钱包不在 BNB Chain；预览不发起交易'):'连接钱包，查看你的链上身份');
  text('referral-count',demo&&state.participated?'2':'—');
  text('referral-bonus',demo?(state.participated?(state.referrer?'+15%':'+10%'):'未参与'):'—');
  const account=demo?DEMO_ADDRESS:wallet?.account;
  const shareURL=new URL('./',location.href); if(account)shareURL.searchParams.set('ref',account);
  $('referral-link').value=account?shareURL.href:'';
  text('referral-link-note',demo?'演示链接使用示例地址，不代表真实推荐关系。':'没有推荐人也可以参与，不会自动分配默认推荐人。');
  text('referrer-value',demo?(state.referrer?shortAddress(state.referrer):'尚未绑定（可选）'):wallet?'合约未部署，无法读取':incomingReferrer?'链接推荐人待确认':'尚未连接钱包');
  $('referrer-value').title=demo?(state.referrer??''):'';
  $('bind-referrer').disabled=demo&&!!state.referrer;
  text('bind-referrer',demo&&state.referrer?'已绑定':'绑定推荐人');
  text('total-supply',demo?formatUnits(2000000n*UNIT+totals.claimedAmount,4)+' 財 · 演示':'未部署');
  text('pending-bnb',demo?'0.004 BNB · 演示':'—');
  text('initial-lp',demo?'尚未永久锁定 · 演示':'尚未建池');
  text('subsequent-lp',demo?'暂无真实链上记录':'—');
  renderLedger();updateClock();
}
function renderIncense() {
  const burning=setIncense(demo ? state.litAt : 0,Date.now()/1000);
  text('shrine-caption',burning?'清香已燃 · 静候財来':'一日一份 · 步步生香');
}
function updateClock() {
  renderIncense();
  const now=Date.now();const day=beijingDay(now);
  if(demo&&state.day!==day){
    if(state.participated)state.rows.push({day:state.day,reward:demoTotals(state,now).todayReward,claimed:false});
    state.day=day;state.participated=false;render();return;
  }
  const seconds=Math.floor((dayStart(day+1)-now)/1000);
  const h=String(Math.floor(seconds/3600)).padStart(2,'0');const m=String(Math.floor(seconds%3600/60)).padStart(2,'0');const s=String(seconds%60).padStart(2,'0');
  text('countdown',`距离北京时间日终 ${h}:${m}:${s}`);
}
function referrerInput(defaultValue='') {
  const container=document.createElement('div');const label=document.createElement('label');label.htmlFor='referrer-input';label.textContent='推荐人地址（可选）';const input=document.createElement('input');input.id='referrer-input';input.placeholder='0x…，留空则不绑定';input.value=defaultValue;input.autocomplete='off';input.spellcheck=false;
  const agreement=document.createElement('label');agreement.className='checkbox-label';const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.id='referrer-consent';const span=document.createElement('span');span.textContent='我确认此推荐人地址，知悉绑定后不可修改。';agreement.append(checkbox,span);container.append(label,input,agreement);return {container,input,checkbox};
}
function validateRef(input, consent, required=false) {
  const value=input.trim();if(!value)return !required|| (toast('请填写推荐人地址。'),false);
  if(!validateAddress(value)||/^0x0{40}$/i.test(value)){toast('请填写有效且非零的钱包地址，并检查大小写校验。');return false;}
  if(value.toLowerCase()===DEMO_ADDRESS.toLowerCase()){toast('不能将自己绑定为推荐人。');return false;}
  if(!consent){toast('请先确认推荐人绑定说明。');return false;}return true;
}
async function participate() {
  if(!demo){await enableDemo();return;}if(busy||state.participated)return;
  const field=state.referrer?null:referrerInput(incomingReferrer??'');
  const confirmed=await dialog({title:'点香招财 · 本地演示',paragraphs:['演示参与金额为 0.001 BNB，不会打开钱包付款。每地址每天最多一份，当日结束后锁定 30 天。','正式参与款用于买币加池，不是可赎回本金。'],extra:field?.container,confirm:'演示点香',check:()=>!field||validateRef(field.input.value,field.checkbox.checked)});
  if(!confirmed||!demo||busy||state.participated)return;
  busy=true;render();await new Promise(resolve=>setTimeout(resolve,550));
  if(field?.input.value.trim())state.referrer=checksumAddress(field.input.value.trim());
  state.participated=true;state.litAt=Date.now()/1000;busy=false;render();void sound.playEffect('incense');toast('演示点香成功，今日一份已记录。');
}
async function bind() {
  if(!demo){toast('合约尚未部署。可开启演示，体验一次性绑定。');return;}if(state.referrer||busy)return;
  const field=referrerInput(incomingReferrer??DEMO_REFERRER);
  const confirmed=await dialog({title:'绑定推荐人 · 本地演示',paragraphs:['首次未绑定的地址可以补绑一次。双方当天都参与，该直接关系当天为双方各增加 0.05 权重；不追溯历史日期。','这里只记录演示关系，不签名、不发链上交易。'],extra:field.container,confirm:'确认演示绑定',check:()=>validateRef(field.input.value,field.checkbox.checked,true)});
  if(confirmed&&demo&&!state.referrer){state.referrer=checksumAddress(field.input.value.trim());render();toast('演示推荐关系已绑定，当天生效。');}
}
function speakFortune() { void sound.playEffect('fortune'); }
async function claim(days) {
  if(!demo||busy)return;
  const selected=state.rows.filter(row=>days.includes(row.day)&&!row.claimed&&unlockAt(row.day)<=Date.now());
  if(!selected.length){toast('暂无可领取奖励。');return;}
  const amount=selected.reduce((n,row)=>n+row.reward,0n);
  const confirmed=await dialog({title:'领取財 · 本地演示',paragraphs:[`本次演示领取 ${formatUnits(amount,6)} 財，共 ${selected.length} 个参与日。`,'这不会生成实际代币或链上交易。正式领取时将由合约核验到期奖励。'],confirm:'演示领取'});
  if(!confirmed||!demo||busy)return;
  busy=true;render();await new Promise(resolve=>setTimeout(resolve,450));
  try{const received=claimDemoRows(state,selected.map(row=>row.day));text('celebration','恭喜发财');$('celebration').classList.remove('show');void $('celebration').offsetWidth;$('celebration').classList.add('show');speakFortune();toast(`演示领取完成：${formatUnits(received,6)} 財。恭喜发财！`);}catch(error){toast(error.message);}finally{busy=false;render();}
}
async function connect() {
  if(wallet){const confirmed=await dialog({title:'已连接钱包（只读）',paragraphs:[wallet.account,wallet.chainId===56?`BNB 余额：${formatUnits(wallet.balance??0n,6)}`:'当前不是 BNB Chain。此预览不会切换网络或发起交易。','网站不会索取私钥、助记词、签名或代币授权。'],confirm:'断开页面连接'});if(confirmed){walletCleanups.forEach(fn=>fn());walletCleanups=[];wallet=null;render();}return;}
  const wallets=availableWallets();
  if(!wallets.length){await dialog({title:'暂未检测到钱包',paragraphs:['请使用支持 BNB Chain 的浏览器钱包，或在手机钱包内置浏览器打开此页面。','你也可以直接开启本地演示，无需安装钱包。'],confirm:'知道了'});return;}
  const container=document.createElement('div');let selected=wallets[0].provider;
  if(wallets.length>1){const label=document.createElement('label');label.textContent='选择钱包';const select=document.createElement('select');select.style.width='100%';wallets.forEach((item,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=item.name;select.append(option);});select.addEventListener('change',()=>selected=wallets[Number(select.value)].provider);container.append(label,select);}
  const confirmed=await dialog({title:'连接钱包 · 只读预览',paragraphs:['连接后仅显示地址、所在网络及 BNB 余额。当前没有已部署合约，不会请求转账、消息签名或代币授权。'],extra:container,confirm:'连接钱包'});
  if(!confirmed)return;
  try{wallet=await connectReadonly(selected);const reset=()=>{walletCleanups.forEach(fn=>fn());walletCleanups=[];wallet=null;render();toast('钱包账户或网络已变化，请重新连接。');};for(const event of ['accountsChanged','chainChanged','disconnect']){selected.on?.(event,reset);walletCleanups.push(()=>selected.removeListener?.(event,reset));}render();toast('钱包已连接，仅启用只读功能。');}catch(error){toast(normalizeError(error));}
}
$('demo-toggle').addEventListener('click',enableDemo);
$('participate-button').addEventListener('click',participate);
$('claim-all').addEventListener('click',()=>{if(demo)claim(demoTotals(state).eligible.map(row=>row.day));});
$('bind-referrer').addEventListener('click',bind);
$('connect-wallet').addEventListener('click',connect);
$('copy-referral').addEventListener('click',async()=>{if(!$('referral-link').value){toast('请先连接钱包或开启演示。');return;}try{await navigator.clipboard.writeText($('referral-link').value);toast('推荐链接已复制。');}catch{$('referral-link').select();toast('自动复制不可用，请复制已选中的链接。');}});
document.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>{tab=button.dataset.tab;renderLedger();}));
$('action-dialog').addEventListener('click',event=>{if(event.target===$('action-dialog')){const r=$('action-dialog').getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)$('action-dialog').close('cancel');}});
text('year',String(new Date().getFullYear()));
render();setInterval(updateClock,1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateClock();});
if(incoming&&!incomingReferrer)toast('链接中的推荐地址无效，未绑定任何推荐人。');
if(CONFIG.mode!=='preview'||CONFIG.transactionsEnabled)throw new Error('此构建仅支持无收款预览，请勿通过修改配置启用真实交易。');
