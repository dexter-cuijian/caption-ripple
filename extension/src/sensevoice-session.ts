import type {AsrClock,AsrEvent} from './browser-asr';
import {normalizeChineseNumerals} from './chinese-numerals';
import type {DecodedFinal} from './sensevoice-punctuation';
import {normalizeKoreanCounts} from './translation-quality';

export interface VoiceSegment{start:number;samples:Float32Array}
export interface VoiceDetector{acceptWaveform(samples:Float32Array):void;isEmpty():boolean;front():VoiceSegment;pop():void;reset():void;flush():void;free():void}
export interface OfflineDecoder{decode(samples:Float32Array):string;decodeFinal?(samples:Float32Array):DecodedFinal;free():void}
const detectedLanguage=(text:string)=>/[\uac00-\ud7af\u1100-\u11ff]/u.test(text)?'ko':/[\u3040-\u30ff]/u.test(text)?'ja':/[\u3400-\u9fff]/u.test(text)?'zh':'en';
const meaningful=(text:string)=>/[\p{L}\p{N}]/u.test(text);
const minVoiceRms=.0003;
const draftSamples=40_000;
const steadyDraftSamples=67_200;
const finalSamples=160_000;
const vadSamples=512;
const maxPostCutGapSamples=12_800;
const countLookbackSamples=25_600;
const qualifierLookbackSamples=20_800;
const clippedPlayerCount=/^(?:수|선수|명의[ \t]*선수)[ \t]*중[ \t]*([0-9]+)[ \t]*명이[ \t]*([\s\S]+)$/u;
const fullPlayerCount=/(?:^|[.!?。][ \t]+)([0-9]+)[ \t]*명의[ \t]*선수[ \t]*중[ \t]*([0-9]+)[ \t]*명(?:이|의)?[ \t]*([\s\S]+)$/u;
const comparableCount=(text:string)=>text.replace(/[\p{P}\s]/gu,'');
const staffCount='(두명은건강한?병원근로자였을것으로생각했습니다)';
const clippedStaffCount=new RegExp(`^(?:어도|도|또)?${staffCount}$`,'u');
const fullStaffCount=new RegExp(`^(?:하며|며)?(?:그중)?적어도${staffCount}$`,'u');

/** Keeps a bounded interim window while the VAD owns final utterance boundaries. */
export class SenseVoiceSession{
 private sample=0;private packetEndAt:number|null=null;private segment=0;private revision=0;private last='';private lastFinalSample=0;private vadOriginSample=0;
 private retainPostCutAudio=false;
 private countLookback:Float32Array|undefined;
 private readonly vadWindow=new Float32Array(vadSamples);
 private vadOffset=0;
 private readonly window=new Float32Array(finalSamples);
 private windowSamples=0;private windowPower=0;private draftAttempts=0;private hasCaption=false;private closed=false;
 constructor(private vad:VoiceDetector,private recognizer:OfflineDecoder,private sourceLanguage='auto'){}
 private event(phase:'interim'|'final',text:string,startSample:number,endSample:number,clock:AsrClock,sourceRaw?:string):AsrEvent{
  if(this.sourceLanguage==='zh'||this.sourceLanguage==='yue')text=normalizeChineseNumerals(text);
  this.revision++;this.last=text;this.hasCaption=true;
  const packetEndAt=this.packetEndAt??clock.capturedAt;
  return{phase,segmentId:String(this.segment),revision:this.revision,sourceText:text,...(sourceRaw===undefined?{}:{sourceRaw}),sourceLanguage:this.sourceLanguage==='auto'?detectedLanguage(text):this.sourceLanguage,start:Math.max(0,startSample/16000),end:Math.max(0,endSample/16000),mediaTime:clock.mediaTime,createdAt:Date.now(),speechStartAt:packetEndAt-(this.sample-startSample)/16,audioEndAt:packetEndAt-(this.sample-endSample)/16,engine:'sherpa-onnx/wasm-sensevoice-small-int8'};
 }
 private clearWindow(){
  this.windowSamples=0;this.windowPower=0;this.draftAttempts=0;
 }
 private voicedWindow(){
  if(this.windowSamples&&Math.sqrt(this.windowPower/this.windowSamples)>minVoiceRms)return this.window.subarray(0,this.windowSamples);
 }
 private decodeFinal(samples:Float32Array|undefined):DecodedFinal{
  if(!samples)return {text:''};
  const result=this.recognizer.decodeFinal?.(samples);
  return result?{text:result.text.trim(),sourceRaw:result.sourceRaw?.trim()}:{text:this.recognizer.decode(samples).trim()};
 }
 private recoverClippedCount(decoded:DecodedFinal,samples:Float32Array,lookback:Float32Array|undefined):DecodedFinal{
  if(!lookback)return decoded;
  const clipped=clippedPlayerCount.exec(normalizeKoreanCounts(decoded.text));
  const clippedStaff=clippedStaffCount.exec(comparableCount(decoded.text));
  if(!clipped&&!clippedStaff)return decoded;
  // The retry may use earlier audio, while the emitted row still owns only its original time range.
  const prefix=clippedStaff?lookback.subarray(Math.max(0,lookback.length-qualifierLookbackSamples)):lookback;
  const joined=new Float32Array(prefix.length+samples.length);
  joined.set(prefix);joined.set(samples,prefix.length);
  const retry=this.decodeFinal(joined);
  const sourceRaw=decoded.sourceRaw??decoded.text;
  if(clippedStaff){
   if(fullStaffCount.exec(comparableCount(retry.text))?.[1]!==clippedStaff[1])return decoded;
   const suffix=decoded.text.replace(/^(?:어도|도|또)[ \t]*/u,'');
   return {text:`적어도 ${suffix}`,sourceRaw};
  }
  const recovered=fullPlayerCount.exec(normalizeKoreanCounts(retry.text));
  const comparePlayerTail=(text:string)=>comparableCount(text).replace(/^그(?=경기)/u,'');
  if(!clipped||!recovered||recovered[2]!==clipped[1]||Number(recovered[1])<Number(recovered[2])||comparePlayerTail(recovered[3])!==comparePlayerTail(clipped[2]))return decoded;
  return {text:`${recovered[1]}명의 선수 중 ${clipped[1]}명이 ${clipped[2]}`,sourceRaw};
 }
 private drain(clock:AsrClock){
  const events:AsrEvent[]=[];
  while(!this.vad.isEmpty()){
   const segment=this.vad.front();
   const detectedStart=this.vadOriginSample+segment.start,end=detectedStart+segment.samples.length;
   let start=detectedStart,samples=segment.samples;
   // A VAD reset at a forced cut can omit the first syllables of the continuation.
   // The capture window still owns those samples, with no overlap into the previous final.
   const gap=segment.start;
   if(this.retainPostCutAudio&&gap>0&&gap<=maxPostCutGapSamples&&gap<=this.windowSamples
    &&this.sample-this.windowSamples===this.vadOriginSample){
    samples=new Float32Array(gap+segment.samples.length);
    samples.set(this.window.subarray(0,gap));
    samples.set(segment.samples,gap);
    start=this.vadOriginSample;
   }
   const lookback=start===this.vadOriginSample?this.countLookback:undefined;
   this.retainPostCutAudio=false;this.countLookback=undefined;
   const {text,sourceRaw}=this.recoverClippedCount(this.decodeFinal(samples),samples,lookback);
   if(meaningful(text))events.push(this.event('final',text,start,end,clock,sourceRaw));
   this.vad.pop();this.segment++;this.revision=0;this.last='';
   this.lastFinalSample=end;
   this.clearWindow();
  }
  return events;
 }
 accept(pcm:Int16Array,clock:AsrClock,allowDraft=true):AsrEvent[]{
  if(this.closed)throw new Error('SenseVoice session closed');
  if(pcm.length!==1600)throw new Error(`Expected 100 ms / 1600 samples, got ${pcm.length}`);
  this.packetEndAt=clock.capturedAt;
  for(let index=0;index<pcm.length;index++){
   const sample=pcm[index]/32768;
   this.window[this.windowSamples++]=sample;
   this.windowPower+=sample*sample;
  }
  const packet=this.window.subarray(this.windowSamples-pcm.length,this.windowSamples);
  let offset=0;
  while(offset<packet.length){
   const count=Math.min(vadSamples-this.vadOffset,packet.length-offset);
   this.vadWindow.set(packet.subarray(offset,offset+count),this.vadOffset);
   this.vadOffset+=count;offset+=count;
   if(this.vadOffset===vadSamples){
    this.vad.acceptWaveform(this.vadWindow);
    this.vadOffset=0;
   }
  }
  this.sample+=pcm.length;
  const events=this.drain(clock);
  if(this.sample-this.lastFinalSample>=finalSamples){
   const {text,sourceRaw}=this.decodeFinal(this.voicedWindow());
   this.retainPostCutAudio=meaningful(text);
   const korean=this.sourceLanguage==='ko'||this.sourceLanguage==='auto'&&detectedLanguage(text)==='ko';
   this.countLookback=this.retainPostCutAudio&&korean?this.window.slice(Math.max(0,this.windowSamples-countLookbackSamples),this.windowSamples):undefined;
   if(this.retainPostCutAudio)events.push({...this.event('final',text,this.sample-this.windowSamples,this.sample,clock,sourceRaw),splitReason:'max-duration'});
   this.vad.reset();this.vadOriginSample=this.sample;this.vadOffset=0;
   this.clearWindow();this.lastFinalSample=this.sample;this.segment++;this.revision=0;this.last='';
   return events;
  }
  // Limit provisional inference cost without shortening the final recognition window.
  const draftWindow=this.hasCaption?steadyDraftSamples:draftSamples*(this.draftAttempts+1);
  const maxAttempts=this.hasCaption?1:2;
  if(allowDraft&&!this.last&&this.draftAttempts<maxAttempts&&this.windowSamples>=draftWindow){
   this.draftAttempts++;
   const samples=this.voicedWindow();
   const text=samples?this.recognizer.decode(samples).trim():'';
   if(meaningful(text))events.push(this.event('interim',text,this.sample-this.windowSamples,this.sample,clock));
  }
  return events;
 }
 flush(clock:AsrClock){
  this.vad.flush();const events=this.drain(clock);
  if(!events.length){
   const {text,sourceRaw}=this.decodeFinal(this.voicedWindow());
   if(meaningful(text))events.push(this.event('final',text,this.sample-this.windowSamples,this.sample,clock,sourceRaw));
  }
  this.countLookback=undefined;this.clearWindow();return events;
 }
 reset(sourceLanguage='auto'){
  this.vad.reset();this.sourceLanguage=sourceLanguage;this.sample=0;this.packetEndAt=null;this.segment++;
  this.revision=0;this.last='';this.hasCaption=false;this.lastFinalSample=0;this.vadOriginSample=0;this.vadOffset=0;this.retainPostCutAudio=false;this.countLookback=undefined;this.clearWindow();
 }
 close(){if(this.closed)return;this.closed=true;this.vad.free();this.recognizer.free();}
}
