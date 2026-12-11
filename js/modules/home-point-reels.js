const coinPaths = [
  [-30, -24, -126], [-21, -34, -245], [-11, -28, -155], [0, -43, 210],
  [11, -30, 175], [21, -36, 250], [30, -24, 135]
];
const amountPattern = /^[-−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;

export function createPointBalanceAnimation(value, isActive) {
  const balance = value.parentElement;
  const reels = balance.querySelector('.home-point-reels');
  if (!reels) return null;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const canAnimate = () => isActive() && !document.hidden && !reduceMotion.matches;
  let finishTimer;
  let coinTimer;
  let coinBurst;

  function stopReels() {
    clearTimeout(finishTimer);
    reels.hidden = true;
    reels.replaceChildren();
    balance.classList.remove('is-reeling');
  }

  function stopCoins() {
    clearTimeout(coinTimer);
    coinBurst?.remove();
    coinBurst = undefined;
  }

  function stop() {
    stopReels();
    stopCoins();
  }

  function finish(finalText) {
    stopReels();
    if (!canAnimate() || value.textContent.trim() !== finalText) return;
    stopCoins();

    coinBurst = document.createElement('span');
    coinBurst.className = 'home-point-coins';
    coinBurst.setAttribute('aria-hidden', 'true');
    coinPaths.forEach(([x, y, rotation], index) => {
      const coin = document.createElement('span');
      coin.className = 'home-point-coin';
      coin.style.setProperty('--home-coin-x', x + 'px');
      coin.style.setProperty('--home-coin-peak', y + 'px');
      coin.style.setProperty('--home-coin-rotation', rotation + 'deg');
      coin.style.setProperty('--home-coin-delay', (index % 3) * 25 + 'ms');
      coinBurst.append(coin);
    });
    balance.append(coinBurst);
    coinTimer = setTimeout(stopCoins, 660);
  }

  function play(amount, unit = '') {
    stop();
    if (!canAnimate() || !amountPattern.test(amount) || !balance.clientWidth) return;

    const digits = [...amount].filter(char => /\d/.test(char)).length;
    const widthUnits = digits * .76 + (amount.length - digits) * .4 + (unit ? 1.2 : 0);
    const textSize = parseFloat(getComputedStyle(value).fontSize);
    reels.style.fontSize = Math.min(textSize, balance.clientWidth / widthUnits) + 'px';
    const columns = document.createDocumentFragment();
    let digitIndex = 0;
    let duration = 0;
    for (const char of amount) {
      const cell = document.createElement('span');
      if (!/\d/.test(char)) {
        cell.className = 'home-point-reel-mark';
        cell.textContent = char;
      } else {
        cell.className = 'home-point-reel-digit';
        const track = document.createElement('span');
        track.className = 'home-point-reel-track';
        const steps = 15 + digitIndex % 4;
        const firstDigit = (Number(char) + 20 - steps) % 10;
        duration = 650 + Math.min(digitIndex++, 7) * 60;
        track.style.setProperty('--home-reel-travel', -steps + 'em');
        track.style.setProperty('--home-reel-duration', duration + 'ms');
        for (let step = 0; step <= steps; step++) {
          const number = document.createElement('span');
          number.textContent = (firstDigit + step) % 10;
          track.append(number);
        }
        cell.append(track);
      }
      columns.append(cell);
    }
    if (unit) {
      const suffix = document.createElement('span');
      suffix.className = 'home-point-reel-unit';
      suffix.textContent = unit;
      columns.append(suffix);
    }
    reels.replaceChildren(columns);
    reels.hidden = false;
    balance.classList.add('is-reeling');
    finishTimer = setTimeout(() => finish(unit ? amount + ' ' + unit : amount), duration + 60);
  }

  const stopWhenInactive = () => { if (!canAnimate()) stop(); };
  document.addEventListener('visibilitychange', stopWhenInactive);
  reduceMotion.addEventListener?.('change', stopWhenInactive);
  return {
    play, stop,
    dispose() {
      stop();
      document.removeEventListener('visibilitychange', stopWhenInactive);
      reduceMotion.removeEventListener?.('change', stopWhenInactive);
    }
  };
}

function initHomePoints() {
  const button = document.querySelector('#home-profile-card [data-home-top-action="points"]');
  const value = button?.querySelector('#home-profile-points');
  if (!value) return;
  const onHome = () => document.body.classList.contains('home-page') &&
    !document.body.classList.contains('business-home-v2-active') &&
    !button.hasAttribute('data-card-page-override');
  const animation = createPointBalanceAnimation(value, onHome);
  if (!animation) return;
  let lastAnimated = '';
  function render() {
    const amount = value.textContent.trim();
    if (!onHome() || document.hidden || !amountPattern.test(amount)) {
      animation.stop();
      return;
    }
    if (lastAnimated === amount) return;
    lastAnimated = amount;
    animation.play(amount);
  }
  // The reel is decorative. The normal balance text remains the only value read by the app.
  const observer = new MutationObserver(render);
  observer.observe(value, { childList: true, characterData: true, subtree: true });
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  observer.observe(button, { attributes: true, attributeFilter: ['data-card-page-override'] });
  document.addEventListener('visibilitychange', render);
  render();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initHomePoints, { once: true });
else initHomePoints();
