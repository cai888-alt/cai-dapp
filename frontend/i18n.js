import { messages } from './locales/messages.js';
import { rules } from './locales/rules.js';
import { feedback } from './locales/feedback.js';
import { accelerated } from './locales/fast.js';

export const languages = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko'];
const storageKey = 'cai:language:v1';
const fast = /\/testnet\/fast\/dapp\//.test(location.pathname);
let language = 'zh-CN';
try { const saved = localStorage.getItem(storageKey); if (languages.includes(saved)) language = saved; } catch { /* Private browsing remains usable. */ }

// The accelerated build uses the same messages with explicitly different time units.
export function periodCopy(value, locale = 'zh-CN') {
  const pairs = locale === 'en' ? [['30–31 days', '30–31 minutes'], ['30 days', '30 minutes'], ['365 days', '365 cycles'], ['Beijing 00:00', 'each full minute'], ['calendar day', 'test cycle'], ['day-end', 'cycle-end'], ['daily', 'per-cycle'], ['Daily', 'Per-cycle'], ['today', 'this cycle'], ['Today', 'This cycle'], ['days', 'cycles'], ['day', 'cycle'], ['Year 1', 'Cycles 1–365'], ['Year 2', 'Cycles 366–730'], ['Year 3', 'Cycles 731–1095'], ['Year 4', 'Cycles 1096–1460'], ['Year 5 onward', 'Cycle 1461 onward'], ['first year', 'first 365 cycles']]
    : locale === 'ja' ? [['30～31 日', '30～31 分'], ['30 日', '30 分'], ['365 日', '365 テスト周期'], ['北京時間 00:00', '毎分00秒'], ['自然日', 'テスト周期'], ['一日の終了', '周期終了'], ['日末', '期末'], ['当日', '当期'], ['本日', '今期'], ['毎日', '毎期'], ['日ごと', '周期ごと'], ['日別', '周期別'], ['日数', '周期数'], ['参加日', '参加周期'], ['日付', '周期'], ['1日1回', '1期1回'], ['1日につき', '1期につき'], ['1年目', '1～365期'], ['2年目', '366～730期'], ['3年目', '731～1095期'], ['4年目', '1096～1460期'], ['5年目以降', '1461期以降'], ['初年度', '最初の365期']]
    : locale === 'ko' ? [['30~31일', '30~31분'], ['30일', '30분'], ['365일', '365 테스트 주기'], ['베이징 00:00', '매분 정각'], ['자연일', '테스트 주기'], ['하루가 끝난 후', '주기 종료 후'], ['일 마감', '주기 마감'], ['당일', '당기'], ['오늘', '이번 주기'], ['매일', '매 주기'], ['일일', '주기별'], ['일별', '주기별'], ['참여일', '참여 주기'], ['날짜', '주기'], ['하루 한 번', '주기당 한 번'], ['하루에 한 번', '주기당 한 번'], ['1년 차', '1~365기'], ['2년 차', '366~730기'], ['3년 차', '731~1095기'], ['4년 차', '1096~1460기'], ['5년 차부터', '1461기부터'], ['첫해', '첫 365기']]
    : [['30～31 天', '30～31 分鐘'], ['30 天', '30 分鐘'], ['365 天', '365 個測試週期'], ['北京时间 00:00', '北京时间整分钟'], ['北京時間 00:00', '北京時間整分鐘'], ['自然日', '測試週期'], ['第 5 年起', '第 1461 期起'], ['首年', '首個 365 期'], ['当天', '当期'], ['當天', '當期'], ['当日', '当期'], ['當日', '當期'], ['今天', '本期'], ['今日', '本期'], ['每日', '每期'], ['每天', '每期'], ['同一天', '同一週期'], ['同日', '同期'], ['日终', '期末'], ['日終', '期末'], ['参与日', '参与周期'], ['參與日', '參與週期'], ['按日', '按期'], ['逐日', '逐期'], ['日期', '週期'], ['一日一份', '每期一份']];
  for (const [a, b] of pairs) value = value.replaceAll(a, b);
  // Match the established accelerated builder's Simplified Chinese wording exactly.
  if (locale === 'zh-CN') value = value.replaceAll('分鐘', '分钟').replaceAll('個測試週期', '个测试周期').replaceAll('測試週期', '测试周期').replaceAll('週期', '周期').replaceAll('首個', '首个');
  return value;
}
const entries = [...messages, ...rules, ...feedback, ...accelerated];
const exact = new Map(entries.map(row => [row[0], row]));
if (fast) for (const row of entries) {
  const source = periodCopy(row[0]);
  if (!exact.has(source)) exact.set(source, row.map((value, index) => periodCopy(value, languages[index])));
}
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const patterns = [...exact.values()].filter(row => /\{\d+\}/.test(row[0])).map(row => ({
  row, slots: [...row[0].matchAll(/\{(\d+)\}/g)].map(match => match[1]),
  expression: new RegExp('^' + row[0].split(/\{\d+\}/).map(escape).join('([\\s\\S]*?)') + '$')
}));
export function translate(source, locale = language, depth = 0) {
  if (locale === 'zh-CN' || depth > 5 || !source) return source;
  const index = languages.indexOf(locale), trimmed = source.trim();
  const row = exact.get(trimmed);
  if (row) return source.replace(trimmed, row[index]);
  for (const {row: template, slots, expression} of patterns) {
    const match = expression.exec(trimmed);
    if (!match) continue;
    const args = Object.fromEntries(slots.map((slot, i) => [slot, translate(match[i + 1], locale, depth + 1)]));
    return source.replace(trimmed, template[index].replace(/\{(\d+)\}/g, (_, n) => args[n]));
  }
  return source;
}

// Remember source text per DOM node. Language changes never rebuild controls,
// inputs, wallet state, listeners, referral consent or an open confirmation dialog.
const originals = new WeakMap();
const attributes = ['aria-label', 'title', 'placeholder', 'alt', 'content'];
const ignored = 'script,style,code,pre,[translate="no"],.language-control';
function update(node, key, source, assign) {
  let record = originals.get(node); if (!record) { record = new Map(); originals.set(node, record); }
  const old = record.get(key);
  const original = old && source === old.output ? old.source : source;
  const output = translate(original);
  record.set(key, { source: original, output });
  if (source !== output) assign(output);
}
function visit(root) {
  if (root.nodeType === Node.TEXT_NODE) {
    if (root.parentElement && !root.parentElement.closest(ignored)) update(root, 'text', root.data, value => { root.data = value; });
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE || root.matches(ignored)) return;
  for (const key of attributes) if (root.hasAttribute(key)) update(root, key, root.getAttribute(key), value => root.setAttribute(key, value));
  for (const child of root.childNodes) visit(child);
}
export function setLanguage(next, persist = true) {
  if (!languages.includes(next)) return;
  language = next; document.documentElement.lang = next;
  if (persist) try { localStorage.setItem(storageKey, next); } catch { /* Optional preference. */ }
  const selector = document.getElementById('language-select'); if (selector) selector.value = next;
  visit(document.documentElement);
  document.dispatchEvent(new CustomEvent('cai:language', { detail: next }));
}
const control = document.createElement('label'); control.className = 'language-control'; control.setAttribute('translate', 'no');
control.innerHTML = '<span aria-hidden="true">◎</span><select id="language-select" aria-label="Language / 语言 / 語言 / 言語 / 언어"><option value="zh-CN" lang="zh-CN">简体中文</option><option value="zh-TW" lang="zh-TW">繁體中文</option><option value="en" lang="en">English</option><option value="ja" lang="ja">日本語</option><option value="ko" lang="ko">한국어</option></select>';
const host = document.querySelector('.header-actions') || document.querySelector('.site-header');
host?.append(control);
control.querySelector('select').addEventListener('change', event => setLanguage(event.target.value));
setLanguage(language, false);
const observer = new MutationObserver(records => {
  for (const record of records) {
    if (record.type === 'childList') for (const node of record.addedNodes) visit(node);
    else visit(record.target);
  }
});
observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: attributes });
window.addEventListener('storage', event => { if (event.key === storageKey && languages.includes(event.newValue)) setLanguage(event.newValue, false); });
