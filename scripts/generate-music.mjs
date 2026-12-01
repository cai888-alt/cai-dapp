// Original pentatonic arrangement and synthesized instruments; no sampled song.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const output=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../frontend/assets/audio');
fs.mkdirSync(output,{recursive:true});
const sampleRate=22050;
const hz=midi=>440*2**((midi-69)/12);
function wav(samples,peak=.8){
  let maximum=0;for(const value of samples)maximum=Math.max(maximum,Math.abs(value));
  const scale=peak/Math.max(maximum,.001),bytes=Buffer.alloc(44+samples.length*2);
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(sampleRate,24);bytes.writeUInt32LE(sampleRate*2,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(samples.length*2,40);
  for(let i=0;i<samples.length;i++)bytes.writeInt16LE(Math.round(Math.max(-1,Math.min(1,samples[i]*scale))*32767),44+i*2);
  return bytes;
}
function note(track,start,midi,duration,level,kind='pluck',wrap=false){
  const offset=Math.round(start*sampleRate),frequency=hz(midi);
  for(let i=0;i<duration*sampleRate;i++){
    const index=offset+i;if(index>=track.length&&!wrap)break;
    const t=i/sampleRate,phase=2*Math.PI*frequency*t;
    let envelope,sample;
    if(kind==='pad'){
      envelope=Math.sin(Math.PI*t/duration)**2;
      sample=.75*Math.sin(phase)+.16*Math.sin(phase*2.001)+.09*Math.sin(phase*.998);
    }else if(kind==='bell'){
      envelope=Math.min(1,t/.007)*Math.exp(-2.5*t);
      sample=.7*Math.sin(phase)+.2*Math.sin(phase*2.756)*Math.exp(-t*2)+.1*Math.sin(phase*5.404)*Math.exp(-t*4);
    }else{
      envelope=Math.min(1,t/.008)*Math.exp(-2.1*t)*(1-t/duration);
      sample=.68*Math.sin(phase)+.2*Math.sin(phase*2.002)*Math.exp(-t*2)+.09*Math.sin(phase*3)*Math.exp(-t*3)+.03*Math.sin(phase*5)*Math.exp(-t*5);
    }
    track[index%track.length]+=sample*envelope*level;
  }
}
const beat=60/84;
const music=new Float64Array(Math.round(beat*64*sampleRate));
const melody=[
  [[74,2],[71,1],[69,1]],[[66,1],[69,1],[71,2]],
  [[69,1.5],[66,.5],[64,2]],[[62,3],[69,1]],
  [[66,1],[69,1],[74,2]],[[76,1.5],[74,.5],[71,2]],
  [[69,2],[64,1],[66,1]],[[62,4]],
  [[69,1],[71,1],[74,2]],[[78,2],[76,1],[74,1]],
  [[71,1.5],[69,.5],[66,2]],[[64,3],[62,1]],
  [[66,2],[69,1],[71,1]],[[74,1.5],[71,.5],[69,2]],
  [[66,1],[64,1],[62,2]],[[69,2],[62,2]]
];
const chords=[[50,57,62],[47,54,59],[45,52,57],[43,50,57]];
for(let bar=0;bar<16;bar++){
  let cursor=bar*4;
  for(const [midi,length]of melody[bar]){note(music,cursor*beat,midi,3,.34,'pluck',true);note(music,(cursor+.38)*beat,midi,2,.055,'pluck',true);cursor+=length;}
  const chord=chords[bar%4];
  chord.forEach((midi,j)=>note(music,(bar*4)*beat,midi,4*beat,.065/(j+1),'pad',true));
  [0,1.5,2.5].forEach((offset,j)=>note(music,(bar*4+offset)*beat,chord[j]+12,2.1,.10,'pluck',true));
  if(bar%4===0)note(music,bar*4*beat,86,2.5,.035,'bell',true);
}
fs.writeFileSync(path.join(output,'incense-garden.wav'),wav(music,.78));
const incense=new Float64Array(sampleRate*2.2);
note(incense,0,81,2.1,.6,'bell');note(incense,.16,88,1.8,.3,'bell');
fs.writeFileSync(path.join(output,'incense-bell.wav'),wav(incense,.7));
console.log(`Original music loop: ${(music.length/sampleRate).toFixed(2)} s; incense bell: 2.2 s`);
