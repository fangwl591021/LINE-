const width = 1000;
const height = 400;
const loop = 10800;
const routes = [
  {start:0, color:'#9ed9ff', from:[545,147], bend:[447,157], to:[367,235]},
  {start:1450, color:'#c6ef96', from:[308,238], bend:[405,176], to:[510,148]},
  {start:2750, color:'#9ed9ff', from:[639,147], bend:[650,185], to:[738,224]},
  {start:4150, color:'#ffb1a0', from:[687,238], bend:[649,200], to:[616,151]},
  {start:5650, color:'#c6ef96', from:[331,278], bend:[482,340], to:[641,289]},
  {start:7120, color:'#ffb1a0', from:[661,261], bend:[496,302], to:[345,249]}
];

function line(ctx, x, y, endX, endY) {
  ctx.beginPath();
  ctx.moveTo(x,y);
  ctx.lineTo(endX,endY);
  ctx.stroke();
}

function arrow(ctx, x, y, angle, length, edge, fill) {
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0,0);
  ctx.lineTo(-length*.48,-length*.23);
  ctx.lineTo(-length*.48,-length*.075);
  ctx.lineTo(-length,-length*.075);
  ctx.lineTo(-length,length*.075);
  ctx.lineTo(-length*.48,length*.075);
  ctx.lineTo(-length*.48,length*.23);
  ctx.closePath();
  ctx.lineWidth = edge;
  ctx.strokeStyle = '#211b17';
  ctx.fillStyle = fill;
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

function advance(ctx, route, time) {
  const duration = 2050;
  const progress = Math.min(time/duration,1);
  const {from:[x0,y0],bend:[x1,y1],to:[x2,y2],color} = route;
  ctx.setLineDash([6,8]);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.globalAlpha = .8 * (1-Math.max(0,time-1700)/2200);
  ctx.beginPath();
  ctx.moveTo(x0,y0);
  ctx.quadraticCurveTo(x1,y1,x2,y2);
  ctx.stroke();
  ctx.setLineDash([]);
  for (let i=0; i<3; i++) {
    const t = progress-i*.16;
    if (t<=0) continue;
    const u = 1-t;
    const x = u*u*x0+2*u*t*x1+t*t*x2;
    const y = u*u*y0+2*u*t*y1+t*t*y2;
    const angle = Math.atan2(u*(y1-y0)+t*(y2-y1),u*(x1-x0)+t*(x2-x1));
    ctx.globalAlpha = (1-i*.17) * (1-Math.max(0,time-duration)/1550);
    arrow(ctx,x,y,angle,42-i*7,3,color);
    if (i===0 && time<duration) {
      const flagX = x-Math.cos(angle)*24;
      const flagY = y-Math.sin(angle)*24;
      const ripple = Math.sin(time/95)*3;
      ctx.strokeStyle = '#261f14';
      ctx.lineWidth = 2.5;
      line(ctx,flagX,flagY,flagX,flagY-23);
      ctx.beginPath();
      ctx.moveTo(flagX,flagY-23);
      ctx.quadraticCurveTo(flagX+8,flagY-25+ripple,flagX+15,flagY-21);
      ctx.lineTo(flagX+12,flagY-17);
      ctx.lineTo(flagX+15,flagY-13);
      ctx.quadraticCurveTo(flagX+8,flagY-17+ripple,flagX,flagY-15);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.stroke();
    }
  }
}

function volley(ctx, {from,to}, time) {
  const direction = Math.sign(to[0]-from[0]);
  for (let i=0; i<13; i++) {
    const t = (time-i*52)/610;
    if (t<0 || t>1) continue;
    const spread = (i%7-3)*11;
    const x = to[0]+spread-direction*(1-t)*(51+i%4*7);
    const y = to[1]+(i%3-1)*8-(1-t)*(53+i%5*6);
    ctx.globalAlpha = Math.min(1,t*7,(1-t)*7);
    arrow(ctx,x,y,Math.atan2(1,direction*.72),24,1.5,'#ffedb1');
  }
  const impact = (time-580)/480;
  if (impact<0 || impact>1) return;
  ctx.strokeStyle = '#fff0a7';
  ctx.lineWidth = 2.4;
  ctx.globalAlpha = (1-impact)*.95;
  for (let i=0; i<7; i++) {
    const angle = i*Math.PI*2/7;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const r = 6+impact*19;
    line(ctx,to[0]+x*r,to[1]+y*r,to[0]+x*(r+9),to[1]+y*(r+9));
  }
}

export function attachAllianceBattleMap(canvas, signal) {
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
    elapsed += lastTime === undefined ? 0 : Math.min(60,now-lastTime);
    lastTime = now;
    const scale = Math.min(devicePixelRatio || 1,1.5);
    const pixelWidth = Math.round(canvas.clientWidth*scale);
    const pixelHeight = Math.round(canvas.clientHeight*scale);
    if (!pixelWidth || !pixelHeight) return;
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ctx.setTransform(pixelWidth/width,0,0,pixelHeight/height,0,0);
    ctx.clearRect(0,0,width,height);
    for (const route of routes) {
      const phase = (elapsed+loop-route.start)%loop;
      if (phase>=3550) continue;
      advance(ctx,route,phase);
      if (phase>=1450) volley(ctx,route,phase-1450);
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
      ctx.clearRect(0,0,width,height);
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
