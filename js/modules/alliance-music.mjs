const controls = new Map();
let audio;
let enabled = true;

function updateControls() {
  const label = audio && !audio.paused ? '關閉配樂' : '播放配樂';
  for (const button of controls.values()) button.textContent = label;
}

function syncPlayback() {
  if (document.hidden || !enabled || ![...controls.keys()].some(dialog => dialog.open)) {
    audio.pause();
  } else if (audio.paused) {
    // Start in the same call as the entry click, while mobile browsers allow sound.
    void audio.play().catch(updateControls);
  }
}

export function attachAllianceMusic(dialog, button) {
  if (!audio) {
    audio = new Audio();
    audio.preload = 'none';
    audio.loop = true;
    audio.src = new URL('../../assets/alliance-market-city-gates-v1.mp3', import.meta.url).href;
    audio.addEventListener('play', updateControls);
    audio.addEventListener('pause', updateControls);
    document.addEventListener('visibilitychange', syncPlayback);
  }
  controls.set(dialog, button);
  button.onclick = () => {
    enabled = audio.paused;
    syncPlayback();
  };
  dialog.addEventListener('close', () => {
    controls.delete(dialog);
    syncPlayback();
    if (controls.size) return;
    document.removeEventListener('visibilitychange', syncPlayback);
    audio.removeAttribute('src');
    audio.load();
    audio = undefined;
  }, { once: true });
  updateControls();
  syncPlayback();
}
