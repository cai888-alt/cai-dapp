import './experience.js';
import { sound } from './audio.js';
export { sound };
const header=document.querySelector('.site-header');
const controls=document.createElement('section');
controls.className='audio-panel';controls.setAttribute('aria-label','音乐与音效');
controls.innerHTML=`<div class="audio-track"><span class="audio-record" aria-hidden="true">♫</span><div><strong>一炷清香</strong><span>国风轻音乐 · 循环播放</span></div></div><div class="audio-actions"><button class="button button-outline" id="music-toggle" type="button" aria-pressed="false">播放音乐</button><button class="button button-outline" id="effects-toggle" type="button" aria-pressed="true">音效：开</button><button class="button button-outline" id="test-incense" type="button">试听来财来财</button><button class="button button-outline" id="test-sound" type="button">试听恭喜发财</button></div><label class="volume-control" for="audio-volume">音量 <input id="audio-volume" type="range" min="0" max="100" step="1"><output id="audio-volume-value" for="audio-volume">50%</output></label><p id="audio-status" class="audio-status" role="status">点击“播放音乐”开启背景音乐；点香和领取各有提示音。</p>`;
header.insertAdjacentElement('afterend',controls);
const $=id=>document.getElementById(id);
let audition=null;
function render(){
  const playing=Boolean(sound.musicSource)&&sound.context?.state==='running';
  const label=sound.musicRequested?(sound.musicSource?'暂停音乐':'取消加载'):'播放音乐';
  for(const id of ['music-toggle','sound-toggle']){const button=$(id);if(!button)continue;button.textContent=label;button.setAttribute('aria-pressed',String(sound.musicRequested));button.setAttribute('aria-label',label+'，一炷清香');}
  $('effects-toggle').textContent=sound.effectsEnabled?'音效：开':'音效：关';$('effects-toggle').setAttribute('aria-pressed',String(sound.effectsEnabled));
  $('audio-volume').value=String(Math.round(sound.volume*100));$('audio-volume-value').textContent=Math.round(sound.volume*100)+'%';
  controls.classList.toggle('playing',playing);
  const voicePlaying=audition&&sound.effects.size>0;
  $('audio-status').textContent=sound.error||(sound.volume===0?'音量为零，调高后即可听到声音。':voicePlaying?(audition==='incense'?'正在试听“来财来财”，点香成功后也会播放。':'正在试听“恭喜发财”，领取成功后也会播放。'):playing?'正在播放国风轻音乐；祝福语音播放时，音乐会自动降低音量。':sound.musicRequested?'正在加载音乐…':'点击“播放音乐”开启背景音乐；点香和领取各有提示音。');
}
function toggleMusic(){audition=false;if(sound.musicRequested)sound.pauseMusic();else void sound.playMusic();}
$('sound-toggle')?.addEventListener('click',toggleMusic);
$('music-toggle').addEventListener('click',toggleMusic);
$('effects-toggle').addEventListener('click',()=>{audition=null;sound.setEffectsEnabled(!sound.effectsEnabled);});
$('audio-volume').addEventListener('input',event=>{audition=false;sound.setVolume(Number(event.target.value)/100);});
for(const [id,name]of [['test-incense','incense'],['test-sound','fortune']])$(id).addEventListener('click',async()=>{sound.setEffectsEnabled(true);audition=name;render();await sound.playEffect(name);});
// Resume the audio context inside a trusted gesture, before delayed claim completion.
document.addEventListener('click',event=>{if(event.isTrusted&&sound.effectsEnabled&&sound.context?.state!=='running')void sound.prepareEffects();},{capture:true});
sound.addEventListener('change',render);render();
