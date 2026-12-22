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
class FakeAudioContext{
 constructor(){this.state='running';this.currentTime=0;this.destination={};}
 resume(){return Promise.resolve();}
 createGain(){return {gain:{value:0},connect(){}};}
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
console.log('PASS recorded loop start/pause/resume and mute preserves playback intent');
