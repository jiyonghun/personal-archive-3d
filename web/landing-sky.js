// Each group uses the colour and document count of a topic in the presentation map.
const topics = [
  { color: '#b3a0ff', count: 7, x: .16, y: .31, radius: .083, tilt: -.34 },
  { color: '#90b9ed', count: 17, x: .79, y: .28, radius: .112, tilt: -.44 },
  { color: '#edb6d4', count: 18, x: .22, y: .76, radius: .12, tilt: -.29 },
  { color: '#e5bd91', count: 6, x: .91, y: .64, radius: .071, tilt: -.52 },
  { color: '#83ccda', count: 4, x: .078, y: .59, radius: .045, tilt: -.30 },
  { color: '#c6a4ff', count: 7, x: .46, y: .14, radius: .057, tilt: -.46 },
];
function randomSequence(seed) {
  return () => {
    seed = seed * 16807 % 2147483647;
    return (seed - 1) / 2147483646;
  };
}
function circle(ctx, x, y, radius, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}
function glow(ctx, x, y, radius, color, strength) {
  const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, color + strength);
  light.addColorStop(.28, color + '16');
  light.addColorStop(1, color + '00');
  circle(ctx, x, y, radius, light);
}
function drawStars(ctx, width, height) {
  const random = randomSequence(91);
  const count = Math.min(850, Math.round(width * height / 2050));
  for (let i = 0; i < count; i++) {
    const x = random() * width;
    const y = random() * height;
    const distance = Math.hypot((x / width - .5) / .27, (y / height - .47) / .24);
    const brightness = (.2 + random() * .6) * Math.min(1, .09 + distance * .66);
    const radius = .35 + random() ** 3 * 1.15;
    circle(ctx, x, y, radius, 'rgba(212,204,235,' + brightness + ')');
    if (radius > 1.36 && distance > 1) glow(ctx, x, y, radius * 4, '#b9abef', '35');
  }
}
function drawTopic(ctx, topic, width, height, random) {
  // Leave extra clearance around the title on portrait displays.
  const portrait = width < height;
  const x = (.5 + (topic.x - .5) * (portrait ? 1.07 : 1)) * width;
  const y = topic.y * height;
  const radius = Math.min(width * .87, height) * topic.radius;
  const size = Math.max(.76, Math.min(1.7, Math.min(width, height) / 830));
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(topic.tilt);
  glow(ctx, 0, 0, radius * 1.15, topic.color, '18');
  ctx.strokeStyle = topic.color + '38';
  ctx.lineWidth = size * .62;
  ctx.beginPath();
  ctx.ellipse(0, 0, radius * 1.13, radius * .52, 0, 0, Math.PI * 2);
  ctx.stroke();
  const nodes = [];
  for (let i = 0; i < topic.count; i++) {
    const angle = i * 2.399963 + random() * .46;
    const orbit = radius * Math.sqrt((i + .4) / topic.count) * (.83 + random() * .23);
    nodes.push({ x: Math.cos(angle) * orbit, y: Math.sin(angle) * orbit * .65, weight: random() });
  }
  // Keep the nearest-neighbour lines sparse enough to read as a constellation.
  ctx.beginPath();
  for (let i = 1; i < nodes.length; i++) {
    const node = nodes[i];
    const near = nodes.slice(0, i).reduce((best, other) =>
      Math.hypot(other.x - node.x, other.y - node.y) < Math.hypot(best.x - node.x, best.y - node.y) ? other : best);
    ctx.moveTo(node.x, node.y);
    ctx.lineTo(near.x, near.y);
  }
  ctx.strokeStyle = topic.color + '72';
  ctx.lineWidth = size * .8;
  ctx.stroke();
  for (const [index, node] of nodes.entries()) {
    const r = size * (index === 0 ? 2.9 : 1 + node.weight * 1.2);
    glow(ctx, node.x, node.y, r * 4.7, topic.color, index === 0 ? 'b2' : '72');
    circle(ctx, node.x, node.y, r, topic.color);
    circle(ctx, node.x, node.y, r * .48, '#f5efff');
  }
  ctx.restore();
}
function paint(canvas, painter) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);
  painter(ctx, width, height);
}

export function initLandingSky() {
  const sky = document.querySelector('#intro');
  const stars = sky.querySelector('#stars');
  const constellations = sky.querySelector('#constellations');
  function paintSky() {
    paint(stars, drawStars);
    paint(constellations, (ctx, width, height) => {
      const random = randomSequence(123);
      for (const topic of topics) drawTopic(ctx, topic, width, height, random);
    });
  }
  new ResizeObserver(paintSky).observe(sky);
}
