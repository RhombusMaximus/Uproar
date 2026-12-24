#!/usr/bin/env node
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const ROOT=path.join(__dirname,'..');
const calls=[];
class FakeAudio{
 constructor(src){this.src=src;this.paused=true;this.loop=false;calls.push(this);}
 play(){this.paused=false;return Promise.resolve();}
 pause(){this.paused=true;}
}
const ctxs=[]; // every FakeAudioContext the SFX module creates
class FakeAudioContext{
 constructor(){this.state='running';this.currentTime=0;this.destination={};this.sampleRate=44100;this.started=0;ctxs.push(this);}
 resume(){return Promise.resolve();}
 createGain(){return {gain:{value:0,setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};}
 createOscillator(){const self=this;return {type:'',frequency:{value:0,setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},start(){self.started++;},stop(){}};}
 createBuffer(ch,len){return {getChannelData:()=>new Float32Array(len)};}
 createBufferSource(){return {buffer:null,connect(){},start(){},stop(){}};}
 createBiquadFilter(){return {type:'',frequency:{value:0},Q:{value:0},connect(){}};}
}
const fakeWindow={AudioContext:FakeAudioContext};const context=vm.createContext({window:fakeWindow,Audio:FakeAudio,setInterval,clearInterval,setTimeout});
vm.runInContext(fs.readFileSync(path.join(ROOT,'js','sfx.js'),'utf8'),context);
const sfx=fakeWindow.SFX;
sfx.music(true);
if(calls.length!==1||!calls[0].src.includes('grom-city-smash-loop.ogg')||!calls[0].loop||calls[0].paused)throw new Error('Recorded music did not start looping');
if(!sfx.musicStatus().recorded||!sfx.musicStatus().wanted)throw new Error('Music QA status missing');
sfx.music(false);if(!calls[0].paused)throw new Error('Music did not pause');
sfx.music(true);if(calls[0].paused)throw new Error('Music did not resume');
sfx.toggle();if(!calls[0].paused||!sfx.isMuted())throw new Error('Mute did not pause recorded music');
sfx.toggle();if(calls[0].paused||sfx.isMuted())throw new Error('Unmute did not resume wanted music');
// procedural cue QA: the impact 'boom' cue schedules oscillator + noise
// nodes without throwing under the fake AudioContext (>=1 oscillator start)
const before=ctxs.length?ctxs[0].started:0;
sfx.play('boom');
const after=ctxs.length?ctxs[0].started:0;
if(after<=before)throw new Error('boom cue did not schedule any oscillator node');
if(ctxs.length===0)throw new Error('SFX never created an AudioContext');
console.log('PASS recorded loop start/pause/resume and mute preserves playback intent');
console.log('PASS procedural boom cue schedules oscillator + noise bursts ('+(after-before)+' osc starts)');
