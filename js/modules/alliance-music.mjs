const controls = new Map();
const players = new Map();
const musicTracks = [
  '../../assets/alliance-market-city-gates-v2.mp3',
  '../../assets/alliance-home-shu-path-v1.mp3',
  '../../assets/alliance-home-luoyang-lanterns-v1.mp3',
  '../../assets/alliance-home-river-evening-v1.mp3'
].map(path => new URL(path, import.meta.url).href);
const streetSound = new URL('../../assets/alliance-market-shop-ambience-v1.mp3', import.meta.url).href;
let enabled = true;
let remainingTracks = [];
let lastTrack;

function selectTrack(player) {
  if (!remainingTracks.length) remainingTracks = [...musicTracks];
  const options = remainingTracks.filter(track=>track!==lastTrack);
  const nextTrack = options[Math.floor(Math.random()*options.length)];
  remainingTracks = remainingTracks.filter(track=>track!==nextTrack);
  lastTrack = nextTrack;
  player.src = nextTrack;
}

function activeScene() {
  let scene;
  for (const [dialog, control] of controls) {
    if (dialog.open) scene = control.scene;
  }
  return scene;
}

function updateControls() {
  const action = players.get(activeScene())?.paused === false ? '關閉' : '播放';
  for (const {button, scene} of controls.values()) {
    button.textContent = action + (scene === 'street' ? '音效' : '配樂');
  }
}

function playerFor(scene) {
  if (players.has(scene)) return players.get(scene);
  const player = new Audio();
  player.preload = 'none';
  player.loop = scene === 'street';
  if (scene === 'street') player.src = streetSound;
  else {
    selectTrack(player);
    player.addEventListener('ended',syncPlayback);
  }
  player.addEventListener('play', updateControls);
  player.addEventListener('pause', updateControls);
  players.set(scene, player);
  return player;
}

function syncPlayback() {
  const scene = activeScene();
  const player = scene ? playerFor(scene) : undefined;
  const canPlay = enabled && !document.hidden;
  for (const other of players.values()) {
    if (!other.paused && (other !== player || !canPlay)) other.pause();
  }
  if (canPlay && player?.paused) {
    if (scene === 'music' && player.ended) selectTrack(player);
    // Start in the same call as the entry click, while mobile browsers allow sound.
    void player.play().catch(updateControls);
  }
  updateControls();
}

export function attachAllianceMusic(dialog, button, scene = 'music') {
  if (!controls.size) document.addEventListener('visibilitychange', syncPlayback);
  const control = {button, scene};
  controls.set(dialog, control);
  button.onclick = () => {
    enabled = players.get(activeScene())?.paused ?? true;
    syncPlayback();
  };
  dialog.addEventListener('close', () => {
    controls.delete(dialog);
    syncPlayback();
    if (controls.size) return;
    document.removeEventListener('visibilitychange', syncPlayback);
    for (const player of players.values()) {
      player.removeAttribute('src');
      player.load();
    }
    players.clear();
  }, { once: true });
  syncPlayback();
  return nextScene => {
    if (control.scene === nextScene) return;
    control.scene = nextScene;
    syncPlayback();
  };
}

// The carriage sound effects share the same on/off switch as the alliance
// background music and street ambience: one `enabled` flag, no new UI.
export function isAllianceSoundEnabled() {
  return enabled;
}
