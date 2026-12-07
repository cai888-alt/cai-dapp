const urls={
  music:new URL('./assets/audio/incense-garden.wav',import.meta.url),
  incense:new URL('./assets/audio/laicai-bright-v1.wav',import.meta.url),
  fortune:new URL('./assets/audio/gongxi-gentle-v1.wav',import.meta.url)
};

class SoundEngine extends EventTarget {
  constructor(){
    super();this.context=null;this.buffers=new Map();this.loading=new Map();
    this.musicRequested=false;this.musicSource=null;this.musicOffset=0;this.musicStarted=0;
    this.effects=new Set();this.effectsEnabled=true;this.volume=.5;this.error='';
    try{const saved=JSON.parse(localStorage.getItem('cai-audio-v1')||'{}');if(Number.isFinite(saved.volume))this.volume=Math.max(0,Math.min(1,saved.volume));if(typeof saved.effects==='boolean')this.effectsEnabled=saved.effects;}catch{}
    document.addEventListener('visibilitychange',()=>{
      if(!this.context)return;
      if(document.hidden){this.stopEffects();void this.context.suspend().catch(()=>{});}
      else void this.context.resume().catch(()=>this.fail('声音暂停，请点击播放音乐或试听重新启用。'));
    });
    window.addEventListener('pagehide',()=>{this.stopEffects();this.pauseMusic();void this.context?.suspend().catch(()=>{});});
  }
  emit(){this.dispatchEvent(new Event('change'));}
  save(){try{localStorage.setItem('cai-audio-v1',JSON.stringify({volume:this.volume,effects:this.effectsEnabled}));}catch{}}
  fail(message){this.error=message;this.emit();}
  async prime(){
    if(!this.context){
      const AudioContext=window.AudioContext||window.webkitAudioContext;
      if(!AudioContext)throw new Error('此浏览器不支持音频播放，请使用新版浏览器。');
      this.context=new AudioContext();
      this.master=this.context.createGain();this.master.gain.value=this.volume;
      this.musicGain=this.context.createGain();this.musicGain.gain.value=.38;this.musicGain.connect(this.master);
      this.effectsGain=this.context.createGain();this.effectsGain.gain.value=1;this.effectsGain.connect(this.master);
      this.analyser=this.context.createAnalyser();this.analyser.fftSize=2048;
      this.master.connect(this.analyser);this.analyser.connect(this.context.destination);
      this.context.addEventListener('statechange',()=>this.emit());
    }
    if(this.context.state!=='running')await this.context.resume();
    this.error='';this.emit();
  }
  async load(name){
    if(this.buffers.has(name))return this.buffers.get(name);
    if(!this.loading.has(name)){
      const promise=(async()=>{const response=await fetch(urls[name]);if(!response.ok)throw new Error('音频文件加载失败');const data=await response.arrayBuffer();const buffer=await this.context.decodeAudioData(data);this.buffers.set(name,buffer);return buffer;})();
      this.loading.set(name,promise);
      promise.finally(()=>this.loading.delete(name)).catch(()=>{});
    }
    return this.loading.get(name);
  }
  async prepareEffects(){
    if(!this.effectsEnabled)return;
    try{await this.prime();await Promise.all([this.load('fortune'),this.load('incense')]);}
    catch{this.fail('音效未准备好，请点击“试听恭喜发财”重试。');}
  }
  setVolume(value){this.volume=Math.max(0,Math.min(1,Number(value)||0));if(this.master)this.master.gain.setTargetAtTime(this.volume,this.context.currentTime,.025);this.save();this.emit();}
  setEffectsEnabled(value){this.effectsEnabled=Boolean(value);if(!value)this.stopEffects();this.save();this.emit();}
  stopEffects(){for(const source of this.effects){try{source.stop();}catch{}}this.effects.clear();if(this.musicGain)this.musicGain.gain.setTargetAtTime(.38,this.context.currentTime,.1);}
  pauseMusic(){
    this.musicRequested=false;
    if(this.musicSource){this.musicOffset=(this.musicOffset+this.context.currentTime-this.musicStarted)%this.musicSource.buffer.duration;try{this.musicSource.stop();}catch{}this.musicSource.disconnect();this.musicSource=null;}
    this.emit();
  }
  async playMusic(){
    if(this.musicRequested)return;
    this.musicRequested=true;this.error='';this.emit();
    try{
      await this.prime();const buffer=await this.load('music');
      if(!this.musicRequested)return;
      const source=this.context.createBufferSource();source.buffer=buffer;source.loop=true;source.connect(this.musicGain);
      this.musicSource=source;this.musicStarted=this.context.currentTime;source.start(0,this.musicOffset%buffer.duration);this.emit();
    }catch{this.musicRequested=false;this.fail('音乐未能播放，请点击重试，并检查浏览器是否将此网站静音。');}
  }
  async playEffect(name){
    if(!this.effectsEnabled||document.hidden)return false;
    try{
      await this.prime();const buffer=await this.load(name);
      if(!this.effectsEnabled||document.hidden)return false;
      this.stopEffects();
      const source=this.context.createBufferSource();source.buffer=buffer;source.connect(this.effectsGain);
      this.effects.add(source);
      this.musicGain.gain.setTargetAtTime(.07,this.context.currentTime,.03);
      source.onended=()=>{source.disconnect();this.effects.delete(source);if(!this.effects.size)this.musicGain.gain.setTargetAtTime(.38,this.context.currentTime,.18);this.emit();};
      source.start();this.emit();return true;
    }catch{this.fail('音效未能播放，请点击“试听恭喜发财”重试。');return false;}
  }
}
export const sound=new SoundEngine();
