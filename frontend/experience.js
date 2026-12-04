import './i18n.js';

const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('./experience.css', import.meta.url).href; document.head.append(css);
const shrine = document.getElementById('shrine');
if (shrine) {
  const depth = document.createElement('div'); depth.className = 'shrine-depth'; depth.setAttribute('aria-hidden', 'true');
  depth.innerHTML = '<div class="shrine-halo"></div><div class="shrine-floor"></div><div class="shrine-light"></div>';
  shrine.prepend(depth);
  const scene = shrine.querySelector('.incense-scene');
  for (const name of ['smoke-three', 'smoke-four']) { const smoke = document.createElement('div'); smoke.className = `smoke ${name}`; smoke.setAttribute('aria-hidden', 'true'); scene.prepend(smoke); }
  const status = document.createElement('p'); status.className = 'incense-status'; status.id = 'incense-status'; status.setAttribute('role', 'status');
  shrine.after(status);
  const fast = /\/testnet\/fast\/dapp\//.test(location.pathname);
  function render() {
    const lit = shrine.classList.contains('lit');
    const label = lit ? '清香已点燃 · 北京时间 00:00 熄灭，重新参与后点亮' : '香未点燃 · 参与成功后点亮，北京时间 00:00 重置';
    const message = fast ? lit ? '本期清香已点燃 · 下一分钟熄灭，重新参与后点亮' : '香未点燃 · 本期参与成功后点亮，每分钟重置' : label;
    // Stable source node avoids needless observer/assistive-technology updates.
    if (status.dataset.state !== String(lit)) { status.dataset.state = String(lit); status.textContent = message; }
    scene.setAttribute('aria-label', lit ? '香已点燃，香头发光，烟雾升起' : '香未点燃，无火光和烟雾');
  }
  new MutationObserver(render).observe(shrine, { attributes: true, attributeFilter: ['class'] }); render();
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
