// Original Web Audio cues for the alliance carriage route. No remote files.
// Dice rattle, hoofbeats and an arrival chime are synthesized on the spot,
// following js/modules/business-island-audio.mjs. The context is created
// only from a user gesture (the roll button), so mobile browsers allow sound.
const hz = midi => 440 * 2 ** ((midi - 69) / 12);

export function createCarriageAudio({ isEnabled = () => true, isCurrent = () => true } = {}) {
  const doc = globalThis.document;
  let context = null, soundBus = null, noiseBuffer = null;
  let destroyed = false, unlocked = false, blocked = false;
  let pendingResume = null, epoch = 0, pendingEffect = '';
  const voices = new Set(), lastCue = new Map();
  const current = () => { try { return !!isCurrent(); } catch { return false; } };
  const enabled = () => { try { return !!isEnabled(); } catch { return false; } };
  const available = () => !destroyed && !doc?.hidden && current();

  function release(voice, stop = false) {
    if (!voices.delete(voice)) return;
    voice.source.onended = null;
    if (stop) { try { voice.source.stop(); } catch { /* The source may already have ended. */ } }
    for (const node of voice.nodes) { try { node.disconnect(); } catch { /* Already disconnected. */ } }
  }

  function clearVoices() {
    for (const voice of [...voices]) release(voice, true);
  }

  function remember(source, nodes) {
    const voice = { source, nodes };
    voices.add(voice);
    source.onended = () => release(voice);
  }

  function tone(frequency, at, duration, volume, type = 'sine', attack = .01, endFrequency = frequency) {
    const source = context.createOscillator(), envelope = context.createGain();
    source.type = type;
    source.frequency.setValueAtTime(frequency, at);
    if (endFrequency !== frequency) source.frequency.exponentialRampToValueAtTime(endFrequency, at + duration);
    envelope.gain.setValueAtTime(.0001, at);
    envelope.gain.linearRampToValueAtTime(volume, at + Math.min(attack, duration * .4));
    envelope.gain.exponentialRampToValueAtTime(.0001, at + duration);
    source.connect(envelope);
    envelope.connect(soundBus);
    remember(source, [source, envelope]);
    source.start(at);
    source.stop(at + duration + .025);
  }

  function noiseBurst(at, duration, volume, filterFrequency = 1200) {
    if (!noiseBuffer) {
      noiseBuffer = context.createBuffer(1, Math.ceil(context.sampleRate * .5), context.sampleRate);
      const pcm = noiseBuffer.getChannelData(0);
      let seed = 35291;
      for (let index = 0; index < pcm.length; index++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        pcm[index] = seed / 2147483648 - 1;
      }
    }
    const source = context.createBufferSource(), filter = context.createBiquadFilter(), envelope = context.createGain();
    source.buffer = noiseBuffer;
    source.loop = true;
    filter.type = 'lowpass';
    filter.frequency.value = filterFrequency;
    filter.Q.value = .45;
    envelope.gain.setValueAtTime(.0001, at);
    envelope.gain.linearRampToValueAtTime(volume, at + .008);
    envelope.gain.exponentialRampToValueAtTime(.0001, at + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(soundBus);
    remember(source, [source, filter, envelope]);
    source.start(at);
    source.stop(at + duration + .025);
  }

  function thud(at, volume) {
    tone(96, at, .12, volume, 'sine', .008, 48);
    noiseBurst(at, .045, volume * .6, 800);
  }

  function play(kind) {
    if (!['dice', 'trot', 'arrive'].includes(kind)) return false;
    if (!enabled() || !available()) return false;
    if (!unlocked || context?.state !== 'running') {
      // The roll gesture starts the resume; the dice cue waits for it so the
      // rattle still lands inside the 1.1s roll animation.
      if (pendingResume && !blocked) pendingEffect = kind;
      return false;
    }
    try {
      const at = context.currentTime + .008;
      const minGap = kind === 'trot' ? .09 : .15;
      if (at - (lastCue.get(kind) ?? -Infinity) < minGap) return false;
      lastCue.set(kind, at);
      if (kind === 'dice') {
        // Six short rattles across the 1.1s dice roll, descending like the island dice cue.
        [0, .11, .23, .36, .52, .72].forEach((delay, index) => {
          tone(390 - index * 23, at + delay, .055, .09 - index * .006, 'triangle', .002, 190 - index * 10);
          noiseBurst(at + delay, .03, .045, 2400);
        });
      } else if (kind === 'trot') {
        thud(at, .16);
      } else {
        [72, 76, 79].forEach((note, index) => tone(hz(note), at + index * .07, .5, .05, 'sine', .015));
      }
      return true;
    } catch { return false; }
  }

  function drainPending() {
    const cue = pendingEffect;
    pendingEffect = '';
    if (cue) play(cue);
  }

  function unlock() {
    if (destroyed) return Promise.resolve(false);
    if (!enabled() || !available()) return Promise.resolve(false);
    try {
      if (!context || context.state === 'closed') {
        const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Ctor) { blocked = true; return Promise.resolve(false); }
        context = new Ctor();
        soundBus = context.createGain();
        soundBus.gain.value = .28;
        soundBus.connect(context.destination);
        const created = context;
        context.onstatechange = () => {
          if (context !== created || destroyed) return;
          if (created.state !== 'running') clearVoices();
        };
      }
      if (context.state === 'running') {
        epoch++;
        pendingResume = null;
        unlocked = true;
        blocked = false;
        drainPending();
        return Promise.resolve(true);
      }
      if (pendingResume) return pendingResume;
      const expected = context, attempt = ++epoch;
      blocked = false;
      // This resume call executes in the roll button click stack, before any await.
      const resumed = context.resume();
      pendingResume = Promise.resolve(resumed).then(() => {
        if (destroyed || context !== expected || attempt !== epoch) return false;
        pendingResume = null;
        if (context.state === 'running') { unlocked = true; blocked = false; drainPending(); return true; }
        blocked = available();
        clearVoices();
        return false;
      }).catch(() => {
        if (!destroyed || context !== expected || attempt !== epoch) return false;
        if (!destroyed && context === expected) { pendingResume = null; blocked = true; clearVoices(); }
        return false;
      });
      return pendingResume;
    } catch {
      pendingResume = null;
      blocked = true;
      clearVoices();
      return Promise.resolve(false);
    }
  }

  function stop() {
    clearVoices();
    lastCue.clear();
    pendingEffect = '';
  }

  function onVisibility() {
    if (!context) return;
    if (doc.hidden) {
      if (context.state === 'running') { try { void context.suspend(); } catch { /* Suspending is best effort. */ } }
    } else if (unlocked && available()) {
      void unlock();
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    unlocked = false;
    epoch++;
    pendingResume = null;
    stop();
    doc?.removeEventListener?.('visibilitychange', onVisibility);
    const old = context;
    context = null;
    if (old) {
      old.onstatechange = null;
      try { void Promise.resolve(old.close()).catch(() => {}); } catch { /* No optional sound failure reaches the game. */ }
    }
    for (const bus of [soundBus]) { try { bus?.disconnect(); } catch { /* Already disconnected. */ } }
    soundBus = null;
    noiseBuffer = null;
  }

  doc?.addEventListener?.('visibilitychange', onVisibility);
  return { unlock, play, stop, destroy, get blocked() { return blocked; } };
