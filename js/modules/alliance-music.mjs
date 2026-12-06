const controls = new Map();
const players = new Map();
const sources = {
  music: new URL('../../assets/alliance-market-city-gates-v2.mp3', import.meta.url).href,
  battle: new URL('../../assets/alliance-map-battle-effects-v1.wav', import.meta.url).href,
  street: new URL('../../assets/alliance-market-shop-ambience-v1.mp3', import.meta.url).href
};
let enabled = true;

function activeScene() {
  let scene;
  for (const [dialog, control] of controls) {
    if (dialog.open) scene = control.scene;
  }
  return scene;
}

function updateControls() {
  const scene = activeScene();
  const action = players.get(scene === 'battle' ? 'music' : scene)?.paused === false ? '關閉' : '播放';
  for (const {button, scene} of controls.values()) {
    button.textContent = action + (scene === 'street' ? '音效' : '配樂');
  }
}

function playerFor(scene) {
  if (players.has(scene)) return players.get(scene);
  const player = new Audio();
  player.preload = 'none';
  player.loop = true;
  player.src = sources[scene];
  player.addEventListener('play', updateControls);
  player.addEventListener('pause', updateControls);
  players.set(scene, player);
  return player;
}

function syncPlayback() {
  const scene = activeScene();
  const canPlay = enabled && !document.hidden;
  const active = new Set();
  if (scene) active.add(playerFor(scene === 'battle' ? 'music' : scene));
  if (scene === 'battle') active.add(playerFor('battle'));
  for (const other of players.values()) {
    if (!other.paused && (!active.has(other) || !canPlay)) other.pause();
  }
  if (canPlay) {
    // Start in the same call as the entry click, while mobile browsers allow sound.
    for (const player of active) {
      if (player.paused) void player.play().catch(updateControls);
    }
  }
  updateControls();
}

export function attachAllianceMusic(dialog, button, scene = 'music') {
  if (!controls.size) document.addEventListener('visibilitychange', syncPlayback);
  const control = {button, scene};
  controls.set(dialog, control);
  button.onclick = () => {
    enabled = players.get(control.scene === 'battle' ? 'music' : control.scene)?.paused ?? true;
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
