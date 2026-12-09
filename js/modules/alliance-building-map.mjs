const WIDTH = 1000;
const HEIGHT = 400;
const CYCLE = 21600;
const MARCH_START = 9100;
const FIRE_START = 15000;

const districts = [
  {
    delay: 0, tile: '#36526b', tileLight: '#6b87a0', cloth: '#a86b38', banner: '#5393ce',
    road: [[455,170],[501,153],[549,167],[605,169],[649,185],[702,176],[744,155]],
    march: [[605,169],[649,185],[669,221],[713,252],[688,300]],
    lots: [
      ['home',510,140,4.7,0.9], ['shop',552,156,3.4,1.05],
      ['city',605,165,0.2,1.12], ['home',710,160,5.9,0.86],
      ['shop',660,174,4.0,0.95], ['home',688,206,5.1,1],
      ['home',565,195,6.1,0.87]
    ]
  },
  {
    delay: 1200, tile: '#344e3f', tileLight: '#6b8568', cloth: '#aa532f', banner: '#85b067',
    road: [[87,296],[136,285],[169,307],[219,321],[271,307],[318,322],[357,305]],
    march: [[264,304],[306,284],[373,229],[461,198],[536,181],[605,165]],
    lots: [
      ['home',110,274,5.4,0.86], ['shop',153,293,3.5,0.94],
      ['city',264,304,0.2,1.05], ['home',317,306,5.2,0.97],
      ['shop',222,308,4.05,1], ['home',196,343,5.55,0.9],
      ['home',292,348,6.1,0.91]
    ]
  },
  {
    delay: 2300, tile: '#72483a', tileLight: '#ab7961', cloth: '#815037', banner: '#c86b52',
    road: [[546,309],[594,296],[636,312],[689,304],[740,326],[784,343],[844,328]],
    march: [[688,300],[618,315],[531,322],[435,321],[346,309],[264,304]],
    lots: [
      ['home',580,283,5.25,0.86], ['shop',626,300,3.65,0.99],
      ['city',688,300,0.15,1.1], ['home',647,336,5.7,0.86],
      ['shop',739,316,4.2,1.08], ['home',770,358,5.25,0.97],
      ['home',819,367,6.15,0.86]
    ]
  }
];

const clamp = value => Math.max(0, Math.min(1, value));
const ease = t => t * t * (3 - 2 * t);

function polygon(ctx, points, fill, stroke = '#4c382a') {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function roadPoint(points, position) {
  const index = Math.min(Math.floor(position), points.length - 2);
  const [x, y] = points[index];
  const [nextX, nextY] = points[index + 1];
  const t = position - index;
  return [x + (nextX - x) * t, y + (nextY - y) * t];
}

function paveRoad(ctx, points, time) {
  const progress = ease(clamp((time - 800) / 4100)) * (points.length - 1);
  if (progress <= 0) return;
  const [endX, endY] = roadPoint(points, progress);
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (let i = 1; i <= Math.floor(progress); i++) ctx.lineTo(...points[i]);
  ctx.lineTo(endX, endY);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [color, width] of [['#755138',13], ['#b98c55',10], ['#e2b975',6]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.setLineDash([1.6, 5]);
  ctx.strokeStyle = '#9b713f';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);
  if (time < 4900) dust(ctx, endX, endY, (time % 430) / 430, 1);
}

function dust(ctx, x, y, progress, size) {
  ctx.save();
  ctx.globalAlpha *= (1 - progress) * 0.72;
  ctx.fillStyle = '#f7d699';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.ellipse(x + (i - 1.5) * (4 + progress * 7) * size, y - (i % 2 + progress * 7) * size,
      (4 + progress * 2) * size, (2 + progress * 2) * size, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function footprint(ctx, w, depth) {
  ctx.fillStyle = '#382b2666';
  ctx.beginPath();
  ctx.ellipse(3, -1, w / 2 + 8, 5 + depth * .28, 0, 0, Math.PI * 2);
  ctx.fill();
  polygon(ctx, [[-w/2-3,0],[w/2+3,0],[w/2+depth+3,-depth*.5],[-w/2+depth,-depth*.5]], '#cd9c65', '#76553a');
}

function roof(ctx, w, depth, wall, rise, scheme) {
  const edge = w / 2 + 4;
  const y = -wall;
  polygon(ctx, [[-edge,y+2],[-edge+depth,y-depth*.51],[-edge+depth*.55,y-rise]], scheme.tileLight);
  polygon(ctx, [[-edge,y+2],[edge,y+2],[edge+depth*.55,y-rise],[-edge+depth*.55,y-rise]], scheme.tile);
  polygon(ctx, [[edge,y+2],[edge+depth,y-depth*.51],[edge+depth*.55,y-rise]], '#41352f');
  ctx.beginPath();
  for (let x = -edge + 4; x < edge; x += 5) {
    ctx.moveTo(x, y + 1);
    ctx.quadraticCurveTo(x + 2, y - rise * .4, x + depth * .55, y - rise);
  }
  ctx.strokeStyle = scheme.tileLight;
  ctx.lineWidth = .8;
  ctx.stroke();
  polygon(ctx, [[-edge-2,y+1],[edge+2,y+1],[edge+1,y+4],[-edge+1,y+4]], '#684733');
  ctx.beginPath();
  ctx.moveTo(-edge + depth * .55 - 2, y - rise - .5);
  ctx.lineTo(edge + depth * .55 + 2, y - rise - .5);
  ctx.strokeStyle = '#e6bd7e';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function walls(ctx, w, depth, height, city) {
  const left = -w / 2;
  const right = w / 2;
  polygon(ctx, [[right,0],[right+depth,-depth*.5],[right+depth,-height-depth*.5],[right,-height]], city ? '#7b7160' : '#875e44');
  polygon(ctx, [[left,0],[right,0],[right,-height],[left,-height]], city ? '#b2a18a' : '#e9c38c');
  if (city) {
    ctx.fillStyle = '#847462';
    for (let y = -4; y > -height; y -= 5) {
      ctx.fillRect(left + 1, y, w - 2, 1);
      for (let x = left + 6 + (y % 2 ? 3 : 0); x < right - 2; x += 8) ctx.fillRect(x, y, 1, 4);
    }
    ctx.fillStyle = '#c8b49a';
    for (let x = left + 1; x < right - 3; x += 7.5) ctx.fillRect(x, -height - 4, 4.7, 5);
  } else {
    ctx.fillStyle = '#875032';
    ctx.fillRect(left + 1, -height, 2, height);
    ctx.fillRect(right - 3, -height, 2, height);
    ctx.fillRect(left + 1, -2.5, w - 2, 2);
  }
}

function finishBuilding(ctx, kind, w, depth, wall, scheme) {
  if (kind === 'city') {
    ctx.fillStyle = '#281e1a';
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(-8, -8);
    ctx.quadraticCurveTo(0,-20,8,-8);
    ctx.lineTo(8,0);
    ctx.fill();
    ctx.fillStyle = '#a75c40';
    ctx.fillRect(-14,-wall-12,28,12);
    roof(ctx,31,depth*.78,wall+12,9,scheme);
    roof(ctx,24,depth*.59,wall+20,7,scheme);
    return;
  }
  ctx.fillStyle = '#643f2e';
  ctx.fillRect(-4,-9,8,9);
  ctx.fillStyle = '#ffe19a';
  ctx.fillRect(-w/2+5,-10,5,5);
  ctx.fillRect(w/2-10,-10,5,5);
  if (kind === 'shop') {
    for (let x = -w/2+2, i = 0; x < w/2-4; x += 5, i++) {
      polygon(ctx, [[x,-9],[x+5,-9],[x+4,-5],[x-1,-5]], i%2 ? '#f8da9b' : scheme.cloth, '');
    }
    ctx.fillStyle = '#70462d';
    ctx.fillRect(-6,-wall+2,12,5);
    ctx.fillStyle = '#f5d99a';
    ctx.fillRect(-3,-wall+4,6,1);
  }
  roof(ctx,w,depth,wall,kind === 'home' ? 10 : 8,scheme);
}

function buildLot(ctx, [kind,x,y,start,size], time, scheme) {
  const stage = (time / 1000 - start) / (kind === 'city' ? 2.55 : 1.75);
  if (stage <= 0) return;
  const city = kind === 'city';
  const w = city ? 62 : kind === 'shop' ? 36 : 28;
  const depth = city ? 19 : 12;
  const wall = city ? 18 : kind === 'shop' ? 15 : 13;
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(size,size);
  footprint(ctx,w,depth);
  if (stage >= .20) {
    ctx.save();
    ctx.scale(1, ease(clamp((stage - .20) / .54)));
    walls(ctx,w,depth,wall,city);
    ctx.restore();
  }
  if (stage >= .72) {
    ctx.save();
    ctx.translate(0,-12 * (1 - ease(clamp((stage - .72) / .28))));
    ctx.globalAlpha *= clamp((stage - .72) * 10);
    finishBuilding(ctx,kind,w,depth,wall,scheme);
    ctx.restore();
  }
  if (stage < 1.05) dust(ctx,-w*.36,-1,(stage * 2) % 1,1);
  ctx.restore();
}

function cart(ctx, points, time) {
  const progress = (time - 7350) / 4750;
  if (progress < 0 || progress > 1) return;
  const [x, y] = roadPoint(points, progress * (points.length - 1));
  ctx.save();
  ctx.translate(x,y - 1);
  ctx.globalAlpha *= clamp(progress*12) * clamp((1-progress)*12);
  ctx.fillStyle = '#35281888';
  ctx.fillRect(-11,0,22,2);
  polygon(ctx,[[-11,-2],[-10,-8],[0,-8],[2,-2]],'#bf995e');
  polygon(ctx,[[3,-2],[3,-6],[7,-6],[8,-10],[11,-10],[12,-7],[8,-4],[7,-1]],'#695039');
  ctx.fillStyle = '#503725';
  for (const wheel of [-8,-1]) {
    ctx.beginPath();
    ctx.arc(wheel,0,2.5,0,Math.PI*2);
    ctx.fill();
  }
  ctx.restore();
}

function marchingParty(ctx, district, time) {
  const path = district.march;
  const progress = (time - MARCH_START - district.delay * .16) / 5200;
  if (progress <= 0 || progress >= 1.18) return;
  ctx.save();
  ctx.globalAlpha *= clamp(progress * 8) * clamp((1.18 - progress) * 5);
  for (let i = 12; i >= 0; i--) {
    const t = progress - i * .013;
    if (t < 0 || t > 1) continue;
    const [x,y] = roadPoint(path,t * (path.length - 1));
    const step = Math.sin(time / 105 + i) * 1.65;
    const row = (i % 3 - 1) * 5;
    ctx.save();
    ctx.translate(x,y + row);
    ctx.strokeStyle = '#382b26';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-1,-3);
    ctx.lineTo(-2 + step,1);
    ctx.moveTo(1,-3);
    ctx.lineTo(2 - step,1);
    ctx.stroke();
    polygon(ctx,[[-3,-3],[3,-3],[3,-8],[-3,-8]],district.banner,'#2c241f');
    polygon(ctx,[[-3,-9],[0,-13],[3,-9]],'#e8c58e','#382b26');
    if (i === 0) {
      ctx.fillStyle = '#5a3b27';
      ctx.fillRect(-5,-25,1.6,22);
      const flutter = Math.sin(time / 150) * 2.2;
      polygon(ctx,[[-4,-25],[9,-24+flutter],[6,-20+flutter],[9,-17+flutter],[-4,-17]],district.banner,'#493022');
    }
    ctx.restore();
  }
  ctx.restore();
}

function burningRoofs(ctx, district, time) {
  const [,cityX,cityY] = district.lots.find(([kind])=>kind==='city');
  const burn = time - FIRE_START - district.delay * .23;
  if (burn <= 0) return;
  const intensity = clamp(burn / 850) * (1 - ease(clamp((burn - 3150) / 2050)));
  ctx.save();
  const opacity = ctx.globalAlpha;
  ctx.translate(cityX,cityY);
  const char = ease(clamp((burn - 1600) / 1300));
  ctx.fillStyle = `rgba(44,29,25,${char * .63})`;
  ctx.beginPath();
  ctx.ellipse(0,-4,35,11,0,0,Math.PI*2);
  ctx.fill();
  if (intensity > 0) {
    for (let i = 0; i < 6; i++) {
      const x = (i - 2.5) * 11;
      const y = -9 - (i % 3) * 7;
      const flicker = Math.sin(time / 95 + i * 1.7);
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(1, intensity * (.93 + flicker * .14));
      polygon(ctx,[[-6,3],[-8,-5],[-4,-13],[-3,-6],[3,-26],[3,-13],[8,-10],[7,1]],'#ef793b','');
      polygon(ctx,[[-4,3],[-2,-5],[1,-11],[1,-5],[4,-13],[5,-2],[4,3]],'#ffdc82','');
      ctx.restore();
    }
    ctx.fillStyle = '#4c4545';
    for (let i = 0; i < 7; i++) {
      const rise = ((burn + 155 * i) % 1800) / 1800;
      ctx.globalAlpha = opacity * intensity * (1 - rise) * .58;
      ctx.beginPath();
      ctx.ellipse(-24 + i * 7 + rise * 17,-27 - rise * 42,5 + rise * 12,5 + rise * 6,0,0,Math.PI*2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function attachAllianceBuildingMap(canvas, signal) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = false;
  let frame = 0;
  let elapsed = 0;
  let lastTime;

  function draw(now) {
    frame = requestAnimationFrame(draw);
    if (lastTime !== undefined && now-lastTime < 32) return;
    elapsed += lastTime === undefined ? 0 : Math.min(65, now-lastTime);
    lastTime = now;
    const density = Math.min(devicePixelRatio || 1, 1.5);
    const width = Math.round(canvas.clientWidth * density);
    const height = Math.round(canvas.clientHeight * density);
    if (!width || !height) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(width / WIDTH, 0, 0, height / HEIGHT, 0, 0);
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    const time = elapsed % CYCLE;
    const reset = ease(clamp((CYCLE - time) / 1150));
    for (const district of districts) {
      const buildTime = time - district.delay;
      if (buildTime <= 0) continue;
      ctx.globalAlpha = reset;
      paveRoad(ctx,district.road,buildTime);
      const damage = ease(clamp((time - FIRE_START - district.delay * .23 - 1250) / 2200));
      for (const lot of district.lots) {
        ctx.globalAlpha = reset * (1 - damage * (lot[0]==='city' ? .83 : .20));
        buildLot(ctx,lot,buildTime,district);
      }
      ctx.globalAlpha = reset;
      if (time < MARCH_START) cart(ctx,district.road,buildTime);
    }
    for (const district of districts) marchingParty(ctx,district,time);
    for (const district of districts) {
      ctx.globalAlpha = reset;
      burningRoofs(ctx,district,time);
    }
    ctx.globalAlpha = 1;
  }

  function sync() {
    if (visible && !document.hidden && !motion.matches) {
      if (!frame) frame = requestAnimationFrame(draw);
    } else {
      cancelAnimationFrame(frame);
      frame = 0;
      lastTime = undefined;
      if (motion.matches) ctx.clearRect(0,0,WIDTH,HEIGHT);
    }
  }
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  });
  observer.observe(canvas);
  document.addEventListener('visibilitychange',sync,{signal});
  motion.addEventListener('change',sync,{signal});
  signal.addEventListener('abort',() => {
    observer.disconnect();
    cancelAnimationFrame(frame);
  },{once:true});
}
