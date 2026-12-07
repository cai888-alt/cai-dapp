import fs from 'node:fs';
import path from 'node:path';
import { keccak256 } from 'ethers';
import { FAST_PROFILE, acceleratedSource } from '../config/fast-test.mjs';

const root = path.resolve('dist/testnet/fast');
const normalBundle = JSON.parse(fs.readFileSync('dist/testnet/bundle.json', 'utf8'));
const normalDeployment = JSON.parse(fs.readFileSync('config/public-testnet-deployment.json', 'utf8'));
const compilerInput = JSON.parse(fs.readFileSync('artifacts/fast/compiler-input.json', 'utf8'));
if (compilerInput.sources['contracts/CaiMining.sol'].content !== acceleratedSource(fs.readFileSync('contracts/CaiMining.sol', 'utf8'))) throw new Error('Recompile fast-test artifacts first');
if (normalBundle.network.chainId !== 97) throw new Error('Fast tests only support chain 97');
const contracts = Object.fromEntries(['CaiMiningFast', 'CaiToken', 'CaiTwapOracle'].map(name => [name === 'CaiMiningFast' ? 'CaiMining' : name, JSON.parse(fs.readFileSync(`artifacts/fast/${name}.json`, 'utf8'))]));
fs.mkdirSync(root, { recursive: true });
fs.cpSync('testnet', root, { recursive: true });
fs.cpSync('frontend/vendor', path.join(root, 'vendor'), { recursive: true });
fs.writeFileSync(path.join(root, 'bundle.json'), JSON.stringify({ ...normalBundle, profile: FAST_PROFILE, contracts, buildId: keccak256(contracts.CaiMining.bytecode) }));
fs.copyFileSync('artifacts/fast/compiler-input.json', path.join(root, 'compiler-input.json'));
fs.copyFileSync('artifacts/fast/derivation.json', path.join(root, 'derivation.json'));
fs.writeFileSync(path.join(root, 'safety.js'), `export { requireTestnet, requireMatchingRuntime } from '../safety.js';
export function nextMinute(timestamp) { return (Math.floor(timestamp / 60) + 3) * 60; }
`);

function one(text, before, after) {
  if (text.split(before).length !== 2) throw new Error(`Fast page template changed: ${before}`);
  return text.replace(before, after);
}
// Only human-facing Chinese copy changes here. Contract arithmetic is derived separately.
function periodCopy(value) {
  for (const [a, b] of [['30～31 天', '30～31 分钟'], ['30 天', '30 分钟'], ['365 天', '365 个测试周期'], ['北京时间 00:00', '北京时间整分钟'], ['自然日', '测试周期'], ['第 5 年起', '第 1461 期起'], ['首年', '首个 365 期'], ['当天', '当期'], ['当日', '当期'], ['今天', '本期'], ['今日', '本期'], ['每日', '每期'], ['每天', '每期'], ['同一天', '同一周期'], ['同日', '同期'], ['日终', '期末'], ['参与日', '参与周期'], ['按日', '按期'], ['逐日', '逐期'], ['日期', '周期'], ['一日一份', '每期一份']]) value = value.replaceAll(a, b);
  return value;
}
let manager = fs.readFileSync('testnet/app.js', 'utf8');
manager = one(manager, 'nextBeijingMidnight, parseStart', 'nextMinute');
manager = manager.replaceAll('nextBeijingMidnight(', 'nextMinute(');
manager = one(manager, "parseStart($('start-time').value, block.timestamp)", 'nextMinute(block.timestamp)');
manager = one(manager, "const storageKey = 'cai-testnet-deployment-v1';", `const storageKey = '${FAST_PROFILE.storageKey}';`);
manager = one(manager, 'const candidateMining = new Contract(target, bundle.contracts.CaiMining.abi, provider);', `const candidateMining = new Contract(target, bundle.contracts.CaiMining.abi, provider);
  if (!await candidateMining.FAST_TEST() || await candidateMining.DAY() !== 60n || await candidateMining.LOCK_DAYS() !== 30n) throw new Error('加速测试版本的时间规则不匹配。');`);
manager = one(manager, "$('mining-address').value = address;", `$('mining-address').value = address;
  const dappURL = new URL('./dapp/', location.href); dappURL.searchParams.set('mining', address);
  $('fast-dapp-link').href = dappURL.href; $('fast-dapp-link').hidden = false;
  $('mining-list').value ||= bundle.manager;`);
manager = one(manager, 'buildId: bundle.buildId };', 'buildId: bundle.buildId, profile: bundle.profile };');
manager = one(manager, "a.download = 'cai-testnet-deployment.json';", "a.download = 'cai-fast-testnet-deployment.json';");
manager = one(manager, '当前第 ${day} 天', '当前第 ${day} 期');
// Display no schedule promises based on stale prefilled dates; the transaction computes its start.
manager = one(manager, "$('confirm-referrer').checked = false;", "$('confirm-referrer').checked = false; $('fast-dapp-link').hidden = true;");
manager += `\nsetInterval(() => { if (provider && mining && !busy && !document.hidden) void action(() => refresh(false)); }, 10000);\n`;
fs.writeFileSync(path.join(root, 'app.js'), periodCopy(manager));

let managementHTML = fs.readFileSync('testnet/index.html', 'utf8');
managementHTML = managementHTML.replaceAll('href="../"', 'href="../../"');
managementHTML = one(managementHTML, '<title>財 · 测试网部署与联调</title>', '<title>財 · 30 分钟加速测试</title>');
managementHTML = one(managementHTML, '<span class="tag">BSC TESTNET · 97</span>', '<span class="tag">加速测试 · 仅链 97</span>');
managementHTML = one(managementHTML, '先在测试网，走完每一步。', '约 30 分钟，完成领取测试。');
managementHTML = one(managementHTML, '<main>', '<main><section class="card"><h2>独立加速版 · 不是正式时间规则</h2><p>1 个招财周期 = 1 分钟；周期结束后再锁定 30 分钟。每 365 分钟减半一次，四次后每期 625 財。合约禁止部署到主网。</p><ol><li>连接指定管理钱包，部署新的加速合约。</li><li>准备 1 tBNB 加 Gas，初始化独立测试池。</li><li>添加招财白名单，再点击安排启动（约 2～3 分钟后）。</li><li>打开下方财神加速 DApp，参与一份，等显示的解锁时间后领取。</li></ol><p>原有测试池、测试財和 30 天奖励仍在原合约。价格参考的 30 分钟观察窗口保持不变。</p><p><a id="fast-dapp-link" hidden>打开财神加速 DApp →</a></p></section>');
managementHTML = one(managementHTML, 'type="datetime-local" step="86400"', 'type="datetime-local" step="60" readonly');
managementHTML = one(managementHTML, '>安排启动</button>', '>安排约 2～3 分钟后启动</button>');
managementHTML = one(managementHTML, '只能安排一次。真实测试网按照实际时间运行；第 d 天奖励在当日结束满 30 天后才能领取。', '只能安排一次，点击时按最新区块计算未来整分钟。每个测试周期结束后锁定 30 分钟，链上到期才能领取；不能手动提前解锁。');
const fastManagement = periodCopy(managementHTML).replace('原有测试池、测试財和 30 分钟奖励仍在原合约。', '原有测试池、测试財和 30 天奖励仍在原合约。');
fs.writeFileSync(path.join(root, 'index.html'), fastManagement);

const dappRoot = path.join(root, 'dapp');
fs.cpSync('dist/testnet/dapp', dappRoot, { recursive: true });
fs.writeFileSync(path.join(dappRoot, 'deployment.json'), JSON.stringify({ chainId: 97, manager: normalDeployment.manager, rpcUrls: normalDeployment.rpcUrls, profile: FAST_PROFILE }, null, 2));
let app = fs.readFileSync('dapp/app.js', 'utf8').replaceAll("from '../../", "from '../../../");
app = one(app, "const historyKey = 'cai:testnet:transactions:v1';", "const historyKey = 'cai:fast-testnet:transactions:v1';");
app = one(app, '共 ${user.count} 日', '共 ${user.count} 期');
app = one(app, 'setInterval(() => { if (!document.hidden) void refresh(); }, 15000);', 'setInterval(() => { if (!document.hidden) void refresh(); }, 10000);');
fs.writeFileSync(path.join(dappRoot, 'app.js'), periodCopy(app));
fs.writeFileSync(path.join(dappRoot, 'client.js'), periodCopy(fs.readFileSync('dapp/client.js', 'utf8')));
let html = fs.readFileSync('dist/testnet/dapp/index.html', 'utf8').replaceAll('"../../', '"../../../');
html = one(html, '<strong>BSC 测试网</strong>', '<strong>加速测试 · 1 分钟一期</strong>');
html = one(html, '<title>財 · 测试网点香招财</title>', '<title>財 · 加速测试点香招财</title>');
html = one(html, '<main id="main">', '<main id="main"><section class="live-status"><strong>独立加速测试：每期 1 分钟，期末再锁定 30 分钟。</strong><span>正式规则仍为一天一期、日终后锁定 30 天。每 365 个测试周期减半；测试币无实际价值。</span><a href="../" class="text-link">部署或恢复加速测试合约</a></section>');
html = periodCopy(html);
// Restore the explicit comparison with production after converting test-only descriptions.
html = html.replace('正式规则仍为一天一期、期末后锁定 30 分钟。', '正式规则仍为一天一期、日终后锁定 30 天。');
html = html.replaceAll('<span>30 天</span>', '<span>30 分钟</span>');
// The number and unit in the hero are separate elements.
html = html.replace('<strong>30 <span>天</span></strong>', '<strong>30 <span>分钟</span></strong>');
for (let i = 1; i <= 5; i++) html = html.replaceAll(`第 ${i} 年`, i === 5 ? '第 1461 期' : `${(i - 1) * 365 + 1}–${i * 365} 期`);
html = html.replace(/aria-label="第一年[^"]+"/, 'aria-label="每365个测试周期减半：10000、5000、2500、1250，最后625"');
html = html.replace('预计解锁日', '预计解锁时间');
fs.writeFileSync(path.join(dappRoot, 'index.html'), html);
// Keep rules specific to this profile, with no claims that a minute is a calendar day.
const rules = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>加速测试规则 · 財</title><link rel="icon" href="../../../assets/favicon.svg"><link rel="stylesheet" href="../../../styles.css"><link rel="stylesheet" href="../../../readability.css"><link rel="stylesheet" href="../../../audio.css"><script type="module" src="../../../audio-controls.js"></script></head><body><div class="preview-banner"><strong>加速测试 · 仅 BSC 测试网 97</strong></div><header class="site-header"><a class="brand" href="./">財</a><a href="./" class="text-link">返回加速 DApp</a></header><main class="legal-main"><h1>30 分钟加速测试规则</h1><div class="legal-content"><article><h2>时间与奖励</h2><p>每个招财周期为 60 秒，启动对齐未来整分钟。周期结束后锁定 30 个周期，即 30 分钟；从参与时间算起约 30～31 分钟可领取。每个地址每期最多一份，前端固定支付 0.001 tBNB，Gas 另计。</p><p>每期起始额度 10,000 財，每 365 个测试周期减半，依次 5,000、2,500、1,250、625，之后固定。无人参与期不增发、不滚存。奖励按最终有效权重向下取整，领取时铸造，逾期不失效。</p></article><article><h2>推荐与领取</h2><p>推荐人可选，需用户明确确认；可一次补绑，当期生效，不追溯过去。禁止自荐和循环。每对直接关系双方当期都参与，双方各增加 0.05 权重，多条关系可叠加。逐期和每笔最多 100 期的批量领取总额一致。</p></article><article id="funds"><h2>资金与阶段</h2><p>初始池仍为 1 tBNB 配 100 万財，另外 100 万在项目钱包，无锁仓和多签。初始 LP 在项目钱包，不能视为已锁定；后续参与款买币加池所得 LP 送销毁地址。重复、超额或不足份额的款项按原规则处理，前端阻止同周期重复付款。</p><p>价格参考仍需至少 30 分钟观察；滑点、处理上限、失败隔离和阶段权限保持原规则。处理暂缓不取消已成功的参与资格。白名单招财、大众招财、开盘按管理操作推进，到账不等于已开放买卖。</p></article><article><h2>与正式版本的区别</h2><p>本版本是独立测试合约，禁止部署到主网。正式规则仍为北京时间一天一期、日终后锁定 30 天，每 365 天减半；原测试网合约也保持该规则。加速测试币和主网币不互通，没有兑换或迁移承诺。加速测试通过不代表独立审计已经完成。</p></article></div><a class="button button-gold" href="./">返回加速 DApp</a></main></body></html>`;
fs.writeFileSync(path.join(dappRoot, 'rules.html'), rules);
console.log('Built isolated accelerated wallet tool and shrine DApp: /testnet/fast/ and /testnet/fast/dapp/');
