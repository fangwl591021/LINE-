const WIDTH = 1000;
const HEIGHT = 400;
const TRADE_START = 10300;
const TRADE_CYCLE = 14300;
const TRAVEL_TIME = 4800;
const MARKET_STOP = 1830;
const CART_GAP = 250;

const districts = [
  {
    delay: 0, tile: '#36526b', tileLight: '#6b87a0', cloth: '#a86b38', cargo: '#457f9e',
    road: [[455,170],[501,153],[549,167],[605,169],[649,185],[702,176],[744,155]],
    tradeRoad: [[605,169],[630,188],[649,223],[665,255],[688,300]],
    lots: [
      ['home',510,140,4.7,0.9], ['shop',552,156,3.4,1.05],
      ['city',605,165,0.2,1.12], ['home',710,160,5.9,0.86],
      ['shop',660,174,4.0,0.95], ['home',688,206,5.1,1],
      ['home',565,195,6.1,0.87]
    ]
  },
  {
    delay: 1200, tile: '#344e3f', tileLight: '#6b8568', cloth: '#aa532f', cargo: '#5b884b',
    road: [[87,296],[136,285],[169,307],[219,321],[271,307],[318,322],[357,305]],
    tradeRoad: [[264,304],[306,284],[373,239],[461,198],[536,181],[605,169]],
    lots: [
      ['home',110,274,5.4,0.86], ['shop',153,293,3.5,0.94],
      ['city',264,304,0.2,1.05], ['home',317,306,5.2,0.97],
      ['shop',222,308,4.05,1], ['home',196,343,5.55,0.9],
      ['home',292,348,6.1,0.91]
    ]
  },
  {
    delay: 2300, tile: '#72483a', tileLight: '#ab7961', cloth: '#815037', cargo: '#a75b44',
    road: [[546,309],[594,296],[636,312],[689,304],[740,326],[784,343],[844,328]],
    tradeRoad: [[688,300],[618,315],[531,329],[435,321],[346,310],[264,304]],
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

function merchantCart(ctx, x, y, direction, step, loaded, district, opacity) {
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(direction,1);
  ctx.globalAlpha *= opacity;
  ctx.fillStyle = '#39291f75';
  ctx.beginPath();
  ctx.ellipse(0,0,21,3.5,0,0,Math.PI*2);
  ctx.fill();

  const hoof = Math.sin(step) * 2.5;
  ctx.strokeStyle = '#4b3526';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(7,-4);
  ctx.lineTo(5+hoof,1);
  ctx.moveTo(14,-4);
  ctx.lineTo(15-hoof,1);
  ctx.moveTo(-3,-6);
  ctx.lineTo(8,-7);
  ctx.stroke();
  polygon(ctx,[[5,-4],[3,-10],[11,-11],[14,-16],[17,-17],[20,-12],[16,-10],[14,-5],[10,-3]],'#876247');

  polygon(ctx,[[-20,-4],[-19,-11],[-7,-11],[-3,-7],[-4,-4]],'#986039');
  ctx.fillStyle = district.cargo;
  ctx.fillRect(-19,-14,8,5);
  if (loaded) {
    polygon(ctx,[[-21,-12],[-21,-18],[-13,-19],[-8,-16],[-9,-11]],'#c88749');
    polygon(ctx,[[-14,-13],[-11,-21],[-7,-22],[-3,-18],[-3,-11]],'#f1e1aa');
    ctx.fillStyle = district.cargo;
    ctx.fillRect(-14,-23,9,3);
  }
  for (const wheel of [-16,-7]) {
    ctx.fillStyle = '#4a382d';
    ctx.beginPath();
    ctx.arc(wheel,-2,3.3,0,Math.PI*2);
    ctx.fill();
    ctx.strokeStyle = '#d6a76b';
    ctx.lineWidth = .9;
    ctx.beginPath();
    ctx.moveTo(wheel + Math.cos(step)*2,-2 + Math.sin(step)*2);
    ctx.lineTo(wheel - Math.cos(step)*2,-2 - Math.sin(step)*2);
    ctx.stroke();
  }
  ctx.restore();
}

function tradeCoins(ctx, [x,y], time) {
  for (let i = 0; i < 6; i++) {
    const t = (time - i * 110) / 1080;
    if (t < 0 || t > 1) continue;
    const rise = ease(t);
    const edge = .62 + Math.abs(Math.cos((t * 1.8 + i * .2) * Math.PI)) * .38;
    const radius = i===0 ? 12 : 8;
    ctx.save();
    ctx.translate(x + (i-2.5) * (5 + rise * 9),y - 19 - rise * 61 + i%2*9);
    ctx.scale(edge,1);
    ctx.globalAlpha *= clamp(t * 10) * clamp((1-t) * 5);
    ctx.fillStyle = '#f6b939';
    ctx.strokeStyle = '#89521b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0,0,radius,0,Math.PI*2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#ffe992';
    ctx.beginPath();
    ctx.arc(0,0,radius-2.5,0,Math.PI*2);
    ctx.stroke();
    ctx.fillStyle = '#a36724';
    ctx.fillRect(-2.1,-2.1,4.2,4.2);
    ctx.restore();
  }
}

function visitMarket(ctx, district, elapsed) {
  const departure = TRADE_START + district.delay * .29;
  if (elapsed < departure) return;
  const time = (elapsed - departure) % TRADE_CYCLE;
  const road = district.tradeRoad;
  const lastPoint = road.length - 1;
  const east = Math.sign(road.at(-1)[0] - road[0][0]);
  const returnTime = TRAVEL_TIME + MARKET_STOP;
  for (let wagon = 2; wagon >= 0; wagon--) {
    const age = time - wagon * CART_GAP;
    if (age < 0 || age > returnTime + TRAVEL_TIME) continue;
    const returning = age >= returnTime;
    const progress = returning ? 1-clamp((age - returnTime) / TRAVEL_TIME) : clamp(age / TRAVEL_TIME);
    const moving = age < TRAVEL_TIME || returning;
    // Stagger parked wagons along the street so their cargo stays visible.
    const position = progress * (lastPoint - wagon * .14);
    const [x,y] = roadPoint(road,position);
    const opacity = clamp(age / 260) * clamp((returnTime + TRAVEL_TIME - age) / 340);
    merchantCart(ctx,x,y,returning ? -east : east,moving ? time / 82 : 0,
      time > TRAVEL_TIME + CART_GAP * 2 + 460,district,opacity);
  }
  tradeCoins(ctx,road.at(-1),time - TRAVEL_TIME - CART_GAP * 2 + 80);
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
    for (const district of districts) {
      const buildTime = Math.min(elapsed,TRADE_START) - district.delay;
      if (buildTime <= 0) continue;
      paveRoad(ctx,district.road,buildTime);
      for (const lot of district.lots) buildLot(ctx,lot,buildTime,district);
    }
    for (const district of districts) visitMarket(ctx,district,elapsed);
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
