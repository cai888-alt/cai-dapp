import './i18n.js';
import { incenseRemaining, incenseTimeLabel } from './incense-clock.js';

const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('./experience.css', import.meta.url).href; document.head.append(css);
const shrine = document.getElementById('shrine');
export function setIncense(litAt = 0, nowSeconds = Date.now() / 1000, known = true) {
  if (!shrine) return false;
  const seconds = known ? incenseRemaining(litAt, nowSeconds) : 0;
  const burning = seconds > 0;
  shrine.classList.toggle('lit', burning);
  const status = document.getElementById('incense-status');
  const message = !known ? '正在核验最近一次点香时间，请稍候或刷新。' : burning ? `香火剩余 ${incenseTimeLabel(seconds)} · 再次有效参与后重新计时 24 小时` : '香未点燃 · 每次有效参与成功后点亮 24 小时';
  if (status && status.dataset.message !== message) { status.dataset.message = message; status.dataset.state = String(burning); status.textContent = message; }
  shrine.querySelector('.incense-scene').setAttribute('aria-label', burning ? '香已点燃，香头发光，烟雾升起' : '香未点燃，无火光和烟雾');
  return burning;
}
if (shrine) {
  const depth = document.createElement('div'); depth.className = 'shrine-depth'; depth.setAttribute('aria-hidden', 'true');
  depth.innerHTML = '<div class="shrine-halo"></div><div class="shrine-floor"></div><div class="shrine-light"></div>';
  shrine.prepend(depth);
  const scene = shrine.querySelector('.incense-scene');
  for (const name of ['smoke-three', 'smoke-four']) { const smoke = document.createElement('div'); smoke.className = `smoke ${name}`; smoke.setAttribute('aria-hidden', 'true'); scene.prepend(smoke); }
  const status = document.createElement('p'); status.className = 'incense-status'; status.id = 'incense-status'; status.setAttribute('aria-live', 'off');
  shrine.after(status);
  setIncense();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const pointer = matchMedia('(hover: hover) and (pointer: fine)');
  let frame = 0;
  const reset = () => { cancelAnimationFrame(frame); shrine.style.setProperty('--tilt-x', '0deg'); shrine.style.setProperty('--tilt-y', '0deg'); shrine.style.setProperty('--shift-x', '0px'); };
  shrine.addEventListener('pointermove', event => {
    if (motion.matches || !pointer.matches) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => { const box = shrine.getBoundingClientRect(), x = (event.clientX - box.left) / box.width - .5, y = (event.clientY - box.top) / box.height - .5; shrine.style.setProperty('--tilt-x', `${-y * 5}deg`); shrine.style.setProperty('--tilt-y', `${x * 7}deg`); shrine.style.setProperty('--shift-x', `${x * 9}px`); });
  });
  shrine.addEventListener('pointerleave', reset); motion.addEventListener('change', reset);
}
