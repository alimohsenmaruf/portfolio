'use strict';
const form = document.getElementById('ask-form');
const question = document.getElementById('question');
const count = document.getElementById('count');
const message = document.getElementById('form-message');
const list = document.getElementById('question-list');
const badge = document.getElementById('question-count');
const labels = { delivered: 'Delivered', seen: 'Seen', answered: 'Answered', rejected: 'Rejected' };
const bodies = new Map();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const STEP = 1 / 120;
let frame = 0, previousFrame = 0, accumulator = 0, drag = null, stageHeight = 460, stageWidth = 0;

async function readJson(response) {
  const body = await response.text();
  try { return JSON.parse(body); }
  catch { throw new Error(`The server returned a non-JSON response (HTTP ${response.status}). Please try again later.`); }
}
function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Recently' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}
function paint(card, body) {
  card.style.transform = `translate3d(${body.x.toFixed(2)}px,${body.y.toFixed(2)}px,0) rotate(${body.angle.toFixed(4)}rad)`;
}
function cardList() { return [...list.querySelectorAll('.question-card')]; }
function updateBounds({ resize = false, previousHeight = stageHeight, hadContents = false, addedIds = new Set() } = {}) {
  const cards = cardList();
  if (!cards.length) { list.style.height = ''; return; }
  const width = Math.max(1, list.clientWidth);
  const reflow = resize && stageWidth > 0 && Math.abs(width - stageWidth) > 1;
  stageWidth = width;
  if (reflow) {
    if (drag) { drag.card.classList.remove('is-dragging'); drag = null; }
    for (const body of bodies.values()) {
      body.initialized = false; body.sleeping = false; body.dragging = false;
      body.vx = 0; body.vy = 0; body.spin = 0; body.quietTime = 0;
    }
  }
  const cols = Math.max(1, Math.min(5, Math.floor((width - 18) / 240)));
  const cardWidth = Math.max(1, Math.floor((width - 18 - (cols - 1) * 10) / cols));
  cards.forEach(card => { card.style.width = `${cardWidth}px`; });
  const maxCardHeight = Math.max(...cards.map(card => card.offsetHeight));
  const rows = Math.ceil(cards.length / cols);
  const layer = Math.max(132, maxCardHeight + 24);
  stageHeight = Math.max(440, 170 + rows * layer + maxCardHeight * .45);
  list.style.height = `${stageHeight}px`;
  const heightDelta = hadContents && !reflow ? stageHeight - previousHeight : 0;
  if (heightDelta > 0) {
    for (const [id, body] of bodies) {
      if (!addedIds.has(id) && body.initialized) {
        body.y += heightDelta;
        body.vx = 0; body.vy = 0; body.spin = 0; body.sleeping = true;
      }
    }
  }
  const gutter = 9;
  cards.forEach((card, index) => {
    const body = bodies.get(card.dataset.questionId);
    if (!body) return;
    const maxX = Math.max(gutter, width - card.offsetWidth - gutter);
    if (!body.initialized) {
      // Begin in loose, alternating layers so cards do not launch from one pile.
      const col = index % cols;
      const row = Math.floor(index / cols);
      const slotWidth = width / cols;
      const topCard = addedIds.has(card.dataset.questionId) && hadContents
        ? cards.filter(other => other !== card).reduce((top, other) => {
          const candidate = bodies.get(other.dataset.questionId);
          return candidate?.initialized && (!top || candidate.y < top.body.y) ? { body: candidate, card: other } : top;
        }, null)
        : null;
      if (topCard) {
        body.x = Math.max(gutter, Math.min(maxX, topCard.body.x));
        body.y = Math.max(8, topCard.body.y - card.offsetHeight - 26);
      } else {
        body.x = Math.max(gutter, Math.min(maxX, col * slotWidth + (slotWidth - card.offsetWidth) / 2 + (Math.random() - .5) * Math.min(18, slotWidth * .05)));
        body.y = Math.max(12, 18 + row * layer + (Math.random() - .5) * 10);
      }
      body.vx = (Math.random() - .5) * 35;
      body.vy = 0;
      body.angle = (Math.random() - .5) * .035;
      body.spin = (Math.random() - .5) * .08;
      body.initialized = true;
      body.sleeping = false;
    } else if (resize) {
      body.x = Math.max(gutter, Math.min(maxX, body.x));
      const boundedY = Math.min(body.y, Math.max(0, stageHeight - card.offsetHeight));
      if (boundedY !== body.y) { body.y = boundedY; body.sleeping = false; }
    }
    paint(card, body);
  });
  startPhysics();
}
function startPhysics() {
  if (!frame && !reducedMotion.matches && !document.hidden) {
    previousFrame = 0; accumulator = 0; frame = requestAnimationFrame(step);
  }
}
function stopPhysics() { if (frame) cancelAnimationFrame(frame); frame = 0; previousFrame = 0; accumulator = 0; }
function step(time) {
  const cards = cardList();
  if (!cards.length || document.hidden || reducedMotion.matches) { stopPhysics(); return; }
  if (!previousFrame) previousFrame = time;
  accumulator += Math.min((time - previousFrame) / 1000, .05);
  previousFrame = time;
  let moving = false;
  let steps = 0;
  while (accumulator >= STEP && steps < 6) { simulate(STEP, cards); accumulator -= STEP; steps++; }
  for (const card of cards) {
    const body = bodies.get(card.dataset.questionId);
    if (body.dragging || !body.sleeping) moving = true;
  }
  if (moving) frame = requestAnimationFrame(step);
  else stopPhysics();
}
function simulate(dt, cards) {
  const width = list.clientWidth;
  const cellSize = 220;
  const buckets = new Map();
  const active = [];
  // Semi-implicit integration with fixed time steps avoids frame-rate dependent bounces.
  for (const card of cards) {
    const body = bodies.get(card.dataset.questionId);
    if (body.dragging) continue;
    const w = card.offsetWidth, h = card.offsetHeight;
    if (!body.sleeping) {
      body.vy = Math.min(1350, body.vy + 1450 * dt);
      body.vx *= Math.pow(.992, dt * 60);
      body.spin *= Math.pow(.985, dt * 60);
      body.x += body.vx * dt; body.y += body.vy * dt; body.angle += body.spin * dt;
      const maxX = Math.max(0, width - w);
      if (body.x < 0) { body.x = 0; body.vx = Math.abs(body.vx) * .32; body.spin += .035; }
      if (body.x > maxX) { body.x = maxX; body.vx = -Math.abs(body.vx) * .32; body.spin -= .035; }
      if (body.y < 0) { body.y = 0; body.vy = Math.abs(body.vy) * .2; }
      if (body.y + h > stageHeight) {
        body.y = Math.max(0, stageHeight - h);
        if (body.vy > 65) { body.vy = -body.vy * .2; body.vx += body.spin * 20; }
        else body.vy = 0;
        body.spin *= .55;
      }
      body.angle = Math.max(-.12, Math.min(.12, body.angle));
    }
    active.push({ card, body, w, h });
  }
  // Spatial buckets keep contact checks fast as the inbox grows.
  for (const item of active) {
    const minX = Math.floor(item.body.x / cellSize), maxX = Math.floor((item.body.x + item.w) / cellSize);
    const minY = Math.floor(item.body.y / cellSize), maxY = Math.floor((item.body.y + item.h) / cellSize);
    const seen = new Set();
    for (let gx = minX; gx <= maxX; gx++) for (let gy = minY; gy <= maxY; gy++) {
      const key = `${gx}:${gy}`, bucket = buckets.get(key) || [];
      for (const other of bucket) {
        if (seen.has(other)) continue;
        seen.add(other);
        resolveContact(item, other);
      }
      bucket.push(item); buckets.set(key, bucket);
    }
  }
  for (const item of active) {
    const { body, card, h } = item;
    const settled = body.y + h >= stageHeight - 1 || body.contact;
    if (!body.dragging && settled && Math.abs(body.vx) < 8 && Math.abs(body.vy) < 9 && Math.abs(body.spin) < .05) body.quietTime = (body.quietTime || 0) + dt;
    else body.quietTime = 0;
    if (body.quietTime > .45) { body.vx = 0; body.vy = 0; body.spin = 0; body.sleeping = true; }
    body.contact = false;
    paint(card, body);
  }
}
function resolveContact(a, b) {
  const A = a.body, B = b.body;
  const overlapX = Math.min(A.x + a.w, B.x + b.w) - Math.max(A.x, B.x);
  const overlapY = Math.min(A.y + a.h, B.y + b.h) - Math.max(A.y, B.y);
  if (overlapX <= 0 || overlapY <= 0) return;
  const bothSleeping = A.sleeping && B.sleeping;
  if (bothSleeping) return;
  let nx = 0, ny = 0, penetration;
  if (overlapX < overlapY) { nx = A.x + a.w / 2 < B.x + b.w / 2 ? -1 : 1; penetration = overlapX; }
  else { ny = A.y + a.h / 2 < B.y + b.h / 2 ? -1 : 1; penetration = overlapY; }
  const approach = (A.vx - B.vx) * nx + (A.vy - B.vy) * ny;
  if (A.sleeping && !B.sleeping && approach < -18) { A.sleeping = false; A.quietTime = 0; }
  if (B.sleeping && !A.sleeping && approach < -18) { B.sleeping = false; B.quietTime = 0; }
  A.contact = true; B.contact = true;
  const invA = A.sleeping ? 0 : 1, invB = B.sleeping ? 0 : 1;
  const invTotal = invA + invB;
  if (!invTotal) return;
  const correction = Math.max(0, penetration - .15) * .72 / invTotal;
  A.x += nx * correction * invA; A.y += ny * correction * invA;
  B.x -= nx * correction * invB; B.y -= ny * correction * invB;
  const relative = (A.vx - B.vx) * nx + (A.vy - B.vy) * ny;
  if (relative < 0) {
    const impulse = -(1.12 * relative) / invTotal;
    A.vx += nx * impulse * invA; A.vy += ny * impulse * invA;
    B.vx -= nx * impulse * invB; B.vy -= ny * impulse * invB;
  }
}
function makeDraggable(card, body) {
  card.tabIndex = 0;
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', 'Question card. Drag to move. Use arrow keys to move it.');
  card.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    event.preventDefault(); card.setPointerCapture(event.pointerId);
    const rect = list.getBoundingClientRect();
    drag = { body, card, dx: event.clientX - rect.left - body.x, dy: event.clientY - rect.top - body.y, lastX: body.x, lastY: body.y, lastTime: event.timeStamp };
    body.dragging = true; body.sleeping = false; card.classList.add('is-dragging'); startPhysics();
  });
  card.addEventListener('pointermove', event => {
    if (!drag || drag.card !== card) return;
    const rect = list.getBoundingClientRect();
    const x = Math.max(0, Math.min(list.clientWidth - card.offsetWidth, event.clientX - rect.left - drag.dx));
    const y = Math.max(0, Math.min(stageHeight - card.offsetHeight, event.clientY - rect.top - drag.dy));
    const elapsed = Math.max(8, event.timeStamp - drag.lastTime);
    body.vx = Math.max(-900, Math.min(900, (x - drag.lastX) / elapsed * 1000));
    body.vy = Math.max(-900, Math.min(900, (y - drag.lastY) / elapsed * 1000));
    body.x = x; body.y = y;
    body.angle = Math.max(-.12, Math.min(.12, body.vx / 7000));
    drag.lastX = x; drag.lastY = y; drag.lastTime = event.timeStamp;
    // The grabbed card pushes nearby cards out of its path.
    for (const other of cardList()) {
      if (other === card) continue;
      const target = bodies.get(other.dataset.questionId);
      const ox = Math.min(body.x + card.offsetWidth, target.x + other.offsetWidth) - Math.max(body.x, target.x);
      const oy = Math.min(body.y + card.offsetHeight, target.y + other.offsetHeight) - Math.max(body.y, target.y);
      if (ox > 0 && oy > 0) {
        target.sleeping = false;
        if (ox < oy) target.vx = body.vx * .32 + (body.x < target.x ? 75 : -75);
        else target.vy = body.vy * .28 + (body.y < target.y ? 85 : -85);
      }
    }
    paint(card, body); startPhysics();
  });
  const endDrag = () => {
    if (!drag || drag.card !== card) return;
    body.dragging = false; card.classList.remove('is-dragging'); drag = null;
    body.vx *= .58; body.vy *= .58; startPhysics();
  };
  card.addEventListener('pointerup', endDrag); card.addEventListener('pointercancel', endDrag); card.addEventListener('lostpointercapture', endDrag);
  card.addEventListener('keydown', event => {
    const moves = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
    if (!moves[event.key]) return;
    event.preventDefault(); const [dx, dy] = moves[event.key];
    body.x = Math.max(0, Math.min(list.clientWidth - card.offsetWidth, body.x + dx));
    body.y = Math.max(0, Math.min(stageHeight - card.offsetHeight, body.y + dy));
    body.vx = dx * 2; body.vy = dy * 2; body.sleeping = false; paint(card, body); startPhysics();
  });
}
function render(items) {
  badge.textContent = `${items.length} ${items.length === 1 ? 'question' : 'questions'}`;
  const oldHeight = stageHeight;
  const hadContents = bodies.size > 0;
  const oldIds = new Set(bodies.keys());
  const addedIds = new Set(items.map(item => String(item.id)).filter(id => !oldIds.has(id)));
  if (drag) { drag.body.dragging = false; drag.card.classList.remove('is-dragging'); }
  drag = null;
  list.replaceChildren();
  const currentIds = new Set(items.map(item => String(item.id)));
  for (const id of bodies.keys()) if (!currentIds.has(id)) bodies.delete(id);
  if (!items.length) {
    stopPhysics(); list.style.height = '';
    const empty = document.createElement('p'); empty.className = 'empty-state';
    empty.textContent = 'No questions yet. You could be the first to ask.'; list.append(empty); return;
  }
  for (const item of items) {
    const id = String(item.id);
    const article = document.createElement('article'); article.className = 'question-card'; article.dataset.questionId = id;
    const meta = document.createElement('div'); meta.className = 'question-meta';
    const who = document.createElement('span'); who.textContent = item.name || 'Anonymous';
    const date = document.createElement('time'); date.dateTime = item.createdAt; date.textContent = dateLabel(item.createdAt);
    meta.append(who, date);
    const text = document.createElement('p'); text.className = 'question-body'; text.textContent = item.question;
    const status = document.createElement('span'); status.className = `status status-${item.status}`; status.textContent = labels[item.status] || 'Delivered';
    article.append(meta, text, status); list.append(article);
    const body = bodies.get(id) || { x: 0, y: 0, vx: 0, vy: 0, angle: 0, spin: 0, initialized: false, dragging: false, sleeping: false };
    bodies.set(id, body); makeDraggable(article, body);
  }
  requestAnimationFrame(() => updateBounds({ resize: true, previousHeight: oldHeight, hadContents, addedIds }));
}
async function load() {
  const response = await fetch('/api/questions'); const data = await readJson(response);
  if (!response.ok) throw new Error(data.error || `Could not load questions (HTTP ${response.status}).`);
  render(Array.isArray(data.questions) ? data.questions : []);
}
question.addEventListener('input', () => { count.textContent = `${question.value.length} / 1200`; });
form.addEventListener('submit', async event => {
  event.preventDefault(); const button = form.querySelector('button'); button.disabled = true; message.textContent = 'Sending…';
  try {
    const response = await fetch('/api/questions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'submit', name: form.elements.name.value, question: question.value }) });
    const data = await readJson(response); if (!response.ok) throw new Error(data.error || 'Could not send your question.');
    form.reset(); count.textContent = '0 / 1200'; message.textContent = 'Your question has been delivered. Thanks for asking.'; await load();
  } catch (error) { message.textContent = error.message; }
  finally { button.disabled = false; }
});
window.addEventListener('resize', () => updateBounds({ resize: true }), { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) stopPhysics(); else startPhysics(); });
reducedMotion.addEventListener?.('change', () => { if (reducedMotion.matches) stopPhysics(); else startPhysics(); });
load().catch(error => {
  badge.textContent = 'Unavailable'; list.style.height = '';
  const empty = document.createElement('p'); empty.className = 'empty-state'; empty.textContent = error.message; list.replaceChildren(empty);
});
