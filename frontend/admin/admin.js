import { CONFIG } from '../config.js';
import { parseAddressList, formatUnits, parseUnits, processAmount, normalizeError } from '../core.js';
import { availableWallets, connectReadonly, validateAddress } from '../wallet.js';
const $=id=>document.getElementById(id);
let demo=false,phase=0,pending=parseUnits('0.025'),busy=false;
const lists={mining:new Map(),buy:new Map()};
const names=['尚未启动','白名单挖矿','大众挖矿（公众交易关闭）','正式开盘'];
const actions=['演示开启白名单挖矿','演示开放大众挖矿','演示正式开盘','已开盘，不可回退'];
function toast(message){$('toast').textContent=message;$('toast').classList.add('show');setTimeout(()=>$('toast').classList.remove('show'),4000);}
function render(){document.querySelectorAll('[data-add]').forEach(b=>b.disabled=!demo||busy);$('phase-next').disabled=!demo||phase===3||busy;$('phase-next').textContent=actions[phase];$('admin-phase').textContent=demo?names[phase]+' · 本地演示':'等待部署';$('admin-pending').textContent=demo?formatUnits(pending,6):'—';$('admin-process').disabled=!demo||processAmount(pending,parseUnits('1'))===0n||busy;$('admin-demo').textContent=demo?'退出本地管理演示':'开启本地管理演示';for(const kind of ['mining','buy']){$(kind+'-list').replaceChildren();if(demo)for(const address of lists[kind].values()){const li=document.createElement('li');li.textContent=address;$(kind+'-list').append(li);}}}
function check(kind){const result=parseAddressList($(kind+'-addresses').value,validateAddress);$(kind+'-feedback').textContent=`有效且去重后的地址：${result.addresses.length}；重复：${result.duplicates}；无效：${result.errors.length}`+(result.errors.length?'\n无效地址：'+result.errors.join('，'):'');return result;}
async function add(kind){if(!demo||busy)return;const result=check(kind);if(result.errors.length||!result.addresses.length){toast('请先修正地址列表；无效地址不会被添加。');return;}if(!confirm(`仅本地演示：将 ${result.addresses.length} 个地址加入${kind==='mining'?'挖矿':'提前买入'}名单，不发起链上交易。`))return;busy=true;render();let added=0;for(let offset=0;offset<result.addresses.length;offset+=CONFIG.maxWhitelistBatch){const batch=result.addresses.slice(offset,offset+CONFIG.maxWhitelistBatch);await new Promise(resolve=>setTimeout(resolve,150));for(const address of batch){const key=address.toLowerCase();if(!lists[kind].has(key)){lists[kind].set(key,address);added++;}}$(kind+'-feedback').textContent=`本地演示已处理 ${Math.min(offset+batch.length,result.addresses.length)} / ${result.addresses.length} 个地址。`;}busy=false;$(kind+'-feedback').textContent=`演示完成，新增 ${added} 个地址。该名单现有 ${lists[kind].size} 个地址；另一份名单未改变。`;render();}
$('manager').textContent=CONFIG.manager;
$('admin-demo').addEventListener('click',()=>{if(busy)return;demo=!demo;if(demo){phase=0;pending=parseUnits('0.025');lists.mining.clear();lists.buy.clear();}render();toast(demo?'仅在本页面内演示管理操作。':'已退出演示，没有链上变更。');});
$('admin-connect').addEventListener('click',async()=>{const choices=availableWallets();if(!choices.length){toast('未检测到钱包，请使用钱包浏览器或浏览器扩展。');return;}try{const wallet=await connectReadonly(choices[0].provider);const isManager=wallet.account.toLowerCase()===CONFIG.manager.toLowerCase();$('wallet-status').textContent=wallet.account+' · '+(isManager?'匹配指定管理地址':'不是指定管理地址')+'；当前仅只读，无真实管理功能。';}catch(e){toast(normalizeError(e));}});
document.querySelectorAll('[data-check]').forEach(b=>b.addEventListener('click',()=>check(b.dataset.check)));
document.querySelectorAll('[data-add]').forEach(b=>b.addEventListener('click',()=>add(b.dataset.add)));
$('phase-next').addEventListener('click',()=>{if(!demo||phase>=3)return;if(confirm(`仅本地演示：切换到“${names[phase+1]}”。正式开盘后不可回退。`)){phase++;render();}});
$('admin-process').addEventListener('click',()=>{if(!demo)return;const amount=processAmount(pending,parseUnits('1'));if(!amount)return;pending-=amount;$('process-feedback').textContent=`本地演示处理 ${formatUnits(amount,6)} BNB：一半买币，另一半配池。没有真实资金移动。`;render();});
render();
