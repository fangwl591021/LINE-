import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCarriageAudio} from '../js/modules/alliance-carriage-audio.mjs';

// Recording stub AudioContext: no real sound, every scheduled node is observable.
let built, resumes, instance, resolveResume, resumeBehavior;
const originalContext = globalThis.AudioContext;
const originalDocument = globalThis.document;

function installStub() {
  built = 0; resumes = 0; instance = null; resolveResume = null; resumeBehavior = 'ok';
  globalThis.AudioContext = class {
    constructor() {
      built++;
      instance = this;
      this.state = 'suspended';
      this.currentTime = 100;
      this.sampleRate = 44100;
      this.destination = {};
      this.oscillators = [];
      this.noises = [];
    }
    createGain() {
      return {gain:{value:0,setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){}};
    }
    createBuffer(channels,length) { return {getChannelData:()=>new Float32Array(length)}; }
    createOscillator() {
      const osc = {type:'',frequency:{value:0,setValueAtTime(v){osc.frequency.value=v;},exponentialRampToValueAtTime(){}},connect(){},start(){osc.started=true;},stop(){},onended:null};
      this.oscillators.push(osc);
      return osc;
    }
    createBufferSource() {
      const src = {buffer:null,loop:false,connect(){},start(){src.started=true;},stop(){},onended:null};
      this.noises.push(src);
      return src;
    }
    createBiquadFilter() { return {type:'',frequency:{value:0},Q:{value:0},connect(){},disconnect(){}}; }
    resume() {
      resumes++;
      if (resumeBehavior === 'reject') return Promise.reject(new Error('blocked'));
      if (resumeBehavior === 'deferred') {
        this.state = 'running';
        return new Promise(resolve => { resolveResume = resolve; });
      }
      this.state = 'running';
      return Promise.resolve();
    }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
  };
}

function restoreStub() {
  globalThis.AudioContext = originalContext;
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
}

test('no context before the roll gesture; unlock resumes and dice schedules six rattles', async () => {
  installStub();
  try {
    const audio = createCarriageAudio();
    assert.equal(built, 0);
    assert.equal(audio.play('dice'), false);
    assert.equal(built, 0);
    assert.equal(await audio.unlock(), true);
    assert.equal(built, 1);
    assert.equal(resumes, 1);
    assert.equal(audio.play('dice'), true);
    assert.equal(instance.oscillators.length, 6);
    assert.equal(instance.noises.length, 6);
    assert.ok(instance.oscillators.every(osc => osc.started && osc.type === 'triangle'));
    audio.destroy();
  } finally { restoreStub(); }
});

test('dice cue waits for a pending resume and still lands in the roll', async () => {
  installStub();
  resumeBehavior = 'deferred';
  try {
    const audio = createCarriageAudio();
    const unlocking = audio.unlock();
    assert.equal(audio.play('dice'), false);
    assert.equal(instance.oscillators.length, 0);
    resolveResume();
    assert.equal(await unlocking, true);
    assert.equal(instance.oscillators.length, 6);
    audio.destroy();
  } finally { restoreStub(); }
});

test('trot schedules one thud per stride and debounces repeats; arrive plays a three-note arpeggio', async () => {
  installStub();
  try {
    const audio = createCarriageAudio();
    assert.equal(await audio.unlock(), true);
    assert.equal(audio.play('trot'), true);
    assert.equal(instance.oscillators.length, 1);
    assert.equal(instance.noises.length, 1);
    assert.equal(audio.play('trot'), false);
    assert.equal(instance.oscillators.length, 1);
    instance.currentTime = 101;
    assert.equal(audio.play('trot'), true);
    assert.equal(instance.oscillators.length, 2);
    assert.equal(audio.play('arrive'), true);
    const notes = instance.oscillators.slice(2).map(osc => osc.frequency.value);
    assert.equal(notes.length, 3);
    assert.ok(notes[0] < notes[1] && notes[1] < notes[2]);
    assert.ok(Math.abs(notes[0] - 523.25) < 0.01);
    audio.destroy();
  } finally { restoreStub(); }
});

test('disabled switch, hidden page and destroy silence every cue', async () => {
  installStub();
  try {
    const muted = createCarriageAudio({isEnabled: () => false});
    assert.equal(await muted.unlock(), false);
    assert.equal(built, 0);
    assert.equal(muted.play('dice'), false);
    muted.destroy();

    globalThis.document = {hidden: true, addEventListener(){}, removeEventListener(){}};
    const hidden = createCarriageAudio();
    assert.equal(await hidden.unlock(), false);
    assert.equal(built, 0);
    assert.equal(hidden.play('arrive'), false);
    hidden.destroy();
    delete globalThis.document;

    const audio = createCarriageAudio();
    assert.equal(await audio.unlock(), true);
    assert.equal(audio.play('arrive'), true);
    audio.destroy();
    assert.equal(await audio.unlock(), false);
    assert.equal(audio.play('dice'), false);
    assert.equal(instance.state, 'closed');
    assert.doesNotThrow(() => audio.destroy());
  } finally { restoreStub(); }
});

test('rejected resume retries; unsupported audio never blocks the game', async () => {
  installStub();
  resumeBehavior = 'reject';
  try {
    const audio = createCarriageAudio();
    assert.equal(await audio.unlock(), false);
    assert.equal(audio.blocked, true);
    assert.equal(resumes, 1);
    resumeBehavior = 'ok';
    assert.equal(await audio.unlock(), true);
    assert.equal(resumes, 2);
    assert.equal(audio.play('trot'), true);
    audio.destroy();
  } finally { restoreStub(); }

  globalThis.AudioContext = class { constructor() { throw new Error('unsupported'); } };
  try {
    const audio = createCarriageAudio();
    assert.equal(await audio.unlock(), false);
    assert.equal(audio.blocked, true);
    assert.equal(audio.play('dice'), false);
    assert.equal(audio.play('bogus'), false);
    assert.doesNotThrow(() => audio.destroy());
  } finally { restoreStub(); }
});
