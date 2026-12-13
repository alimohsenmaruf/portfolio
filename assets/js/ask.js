'use strict';
const form = document.getElementById('ask-form');
const question = document.getElementById('question');
const count = document.getElementById('count');
const message = document.getElementById('form-message');
const list = document.getElementById('question-list');
const badge = document.getElementById('question-count');
const labels = { delivered: 'Delivered', seen: 'Seen', answered: 'Answered', rejected: 'Rejected' };
const { Engine, Bodies, Body, Composite, Constraint, Sleeping } = Matter;
const engine = Engine.create({ enableSleeping: true });
engine.gravity.y = 1;
engine.gravity.scale = .001;
const bodies = new Map();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const STEP_MS = 1000 / 60;
let frame = 0, previousFrame = 0, accumulator = 0, drag = null;
let stageHeight = 440, stageWidth = 0, walls = [];

async function readJson(response) {
  const body = await response.text();
  try { return JSON.parse(body); }
  catch { throw new Error(`The server returned a non-JSON response (HTTP ${response.status}). Please try again later.`); }
}
function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Recently' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}
function cardList() { return [...list.querySelectorAll('.question-card')]; }
function paint(card, body) {
  const { x, y } = body.position;
  if (Math.abs(x - card._paintX) < .015 && Math.abs(y - card._paintY) < .015 && Math.abs(body.angle - card._paintAngle) < .0001) return;
  card.style.transform = `translate3d(${x.toFixed(3)}px,${y.toFixed(3)}px,0) translate(-50%,-50%) rotate(${body.angle.toFixed(5)}rad)`;
  card._paintX = x; card._paintY = y; card._paintAngle = body.angle;
}
function startPhysics() {
  if (!frame && !reducedMotion.matches && !document.hidden) {
    previousFrame = 0; accumulator = 0; frame = requestAnimationFrame(step);
  }
}
function stopPhysics() {
  if (frame) cancelAnimationFrame(frame);
  frame = 0; previousFrame = 0; accumulator = 0;
}
function containBody(body) {
  const bounds = body.bounds;
  let dx = 0, dy = 0;
  if (bounds.min.x < 1) dx = 1 - bounds.min.x;
  else if (bounds.max.x > stageWidth - 1) dx = stageWidth - 1 - bounds.max.x;
  if (bounds.min.y < 1) dy = 1 - bounds.min.y;
  else if (bounds.max.y > stageHeight - 1) dy = stageHeight - 1 - bounds.max.y;
  if (!dx && !dy) return;
  Body.translate(body, { x: dx, y: dy });
  const vx = body.velocity.x, vy = body.velocity.y;
  if ((dx > 0 && vx < 0) || (dx < 0 && vx > 0)) Body.setVelocity(body, { x: 0, y: vy });
  if ((dy > 0 && vy < 0) || (dy < 0 && vy > 0)) Body.setVelocity(body, { x: body.velocity.x, y: 0 });
}
function step(time) {
  const cards = cardList();
  if (!cards.length || document.hidden || reducedMotion.matches) { stopPhysics(); return; }
  if (!previousFrame) previousFrame = time;
  accumulator += Math.min(time - previousFrame, 50);
  previousFrame = time;
  let steps = 0;
  while (accumulator >= STEP_MS && steps < 3) {
    Engine.update(engine, STEP_MS);
    for (const body of bodies.values()) if (!body.isSleeping) containBody(body);
    accumulator -= STEP_MS;
    steps++;
  }
  let moving = Boolean(drag);
  for (const card of cards) {
    const body = bodies.get(card.dataset.questionId);
    if (!body) continue;
    paint(card, body);
    if (!body.isSleeping) moving = true;
  }
  if (moving) frame = requestAnimationFrame(step);
  else stopPhysics();
}
function updateWalls(width) {
  for (const wall of walls) Composite.remove(engine.world, wall);
  const wallHeight = stageHeight + 600;
  walls = [
    Bodies.rectangle(-24, stageHeight / 2, 48, wallHeight, { isStatic: true, friction: .5, restitution: .2 }),
    Bodies.rectangle(width + 24, stageHeight / 2, 48, wallHeight, { isStatic: true, friction: .5, restitution: .2 }),
    Bodies.rectangle(width / 2, stageHeight + 24, width + 240, 48, { isStatic: true, friction: .6, restitution: .16 }),
  ];
  Composite.add(engine.world, walls);
}
function makeBody(card, x, y) {
  const radius = Math.min(16, Math.max(9, card.offsetWidth * .055));
  return Bodies.rectangle(x, y, card.offsetWidth, card.offsetHeight, {
    chamfer: { radius },
    density: .001,
    friction: .55,
    frictionStatic: .85,
    frictionAir: .018,
    restitution: .28,
    sleepThreshold: 50,
  });
}
function beginConstraint() {
  if (!drag || drag.constraint) return;
  const { body, card, pointerX, pointerY } = drag;
  const dx = pointerX - body.position.x, dy = pointerY - body.position.y;
  const cos = Math.cos(body.angle), sin = Math.sin(body.angle);
  const pointB = { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
  Sleeping.set(body, false);
  drag.constraint = Constraint.create({
    bodyB: body,
    pointA: { x: pointerX, y: pointerY },
    pointB,
    length: 0,
    stiffness: .28,
    damping: .16,
  });
  Composite.add(engine.world, drag.constraint);
  card.classList.add('is-dragging');
  startPhysics();
}
function clearDrag({ fling = false } = {}) {
  if (!drag) return;
  const current = drag;
  clearTimeout(current.timer);
  if (current.constraint) Composite.remove(engine.world, current.constraint);
  current.card.classList.remove('is-dragging');
  drag = null;
  if (fling && current.constraint) {
    const vx = Math.max(-20, Math.min(20, current.body.velocity.x + current.vx * .2));
    const vy = Math.max(-20, Math.min(20, current.body.velocity.y + current.vy * .2));
    Body.setVelocity(current.body, { x: vx, y: vy });
    Body.setAngularVelocity(current.body, Math.max(-.08, Math.min(.08, current.vx * .002)));
  }
  startPhysics();
}
function layoutJar({ rebuild = false, addedIds = new Set() } = {}) {
  const cards = cardList();
  if (!cards.length) { list.style.height = ''; stopPhysics(); return; }
  const width = Math.max(1, list.clientWidth);
  const widthChanged = stageWidth > 0 && Math.abs(width - stageWidth) > 1;
  rebuild = rebuild || widthChanged;
  const oldHeight = stageHeight;
  const oldWidth = stageWidth;
  stageWidth = width;
  // Fit two smaller cards on most phones; use wider cards as room becomes available.
  const minCardWidth = width < 520 ? 124 : 205;
  const gap = 12;
  const cols = Math.max(1, Math.min(5, Math.floor((width - 18 + gap) / (minCardWidth + gap))));
  const cardWidth = Math.max(1, Math.floor((width - 18 - (cols - 1) * gap) / cols));
  cards.forEach(card => { card.style.width = `${cardWidth}px`; });
  const maxCardHeight = Math.max(...cards.map(card => card.offsetHeight));
  const rows = Math.ceil(cards.length / cols);
  const layer = maxCardHeight + 22;
  stageHeight = Math.max(440, 140 + rows * layer + maxCardHeight * .5);
  list.style.height = `${stageHeight}px`;
  if (rebuild) {
    clearDrag();
    for (const body of bodies.values()) Composite.remove(engine.world, body);
    bodies.clear();
  } else if (stageHeight > oldHeight && oldHeight > 0) {
    // Keep the settled pile resting on the deeper floor when a new layer is added.
    const shift = stageHeight - oldHeight;
    for (const body of bodies.values()) Body.setPosition(body, { x: body.position.x, y: body.position.y + shift });
  }
  updateWalls(width);
  if (oldWidth === 0 || rebuild) {
    cards.forEach((card, index) => {
      const col = index % cols, row = Math.floor(index / cols);
      const slot = width / cols;
      const x = col * slot + slot / 2 + (Math.random() - .5) * Math.min(6, slot * .025);
      const y = card.offsetHeight / 2 + 20 + row * layer;
      const body = makeBody(card, x, y);
      bodies.set(card.dataset.questionId, body);
      Composite.add(engine.world, body);
      paint(card, body);
    });
  } else {
    const tops = Array(cols).fill(null);
    for (const card of cards) {
      const id = card.dataset.questionId;
      const body = bodies.get(id);
      if (!body || addedIds.has(id)) continue;
      const col = Math.max(0, Math.min(cols - 1, Math.floor(body.position.x / (width / cols))));
      const top = body.position.y - card.offsetHeight / 2;
      tops[col] = tops[col] === null ? top : Math.min(tops[col], top);
    }
    for (let index = 0; index < cards.length; index++) {
      const card = cards[index], id = card.dataset.questionId;
      if (bodies.has(id)) { paint(card, bodies.get(id)); continue; }
      let col = 0, bestTop = -Infinity;
      for (let candidate = 0; candidate < cols; candidate++) {
        const top = tops[candidate] === null ? stageHeight : tops[candidate];
        if (top > bestTop) { bestTop = top; col = candidate; }
      }
      const slot = width / cols;
      const x = col * slot + slot / 2 + (Math.random() - .5) * Math.min(6, slot * .025);
      const cardTop = tops[col] === null ? stageHeight - card.offsetHeight - 24 : tops[col] - card.offsetHeight - 20;
      const body = makeBody(card, x, Math.max(card.offsetHeight / 2 + 8, cardTop + card.offsetHeight / 2));
      bodies.set(id, body);
      Composite.add(engine.world, body);
      tops[col] = body.position.y - card.offsetHeight / 2;
      paint(card, body);
    }
  }
  startPhysics();
}
function makeDraggable(card, body) {
  card.tabIndex = 0;
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', 'Question card. Drag to move. Use arrow keys to move it.');
  card.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    event.preventDefault(); card.setPointerCapture(event.pointerId);
    const rect = list.getBoundingClientRect();
    const touch = event.pointerType === 'touch';
    const pointerX = event.clientX - rect.left, pointerY = event.clientY - rect.top;
    drag = { body, card, mode: touch ? 'pending' : 'drag', pointerX, pointerY, offsetX: body.position.x - pointerX, offsetY: body.position.y - pointerY, lastPointerX: event.clientX, lastPointerY: event.clientY, lastTime: event.timeStamp, vx: 0, vy: 0 };
    if (touch) drag.timer = setTimeout(() => {
      if (drag?.card === card && drag.mode === 'pending') { drag.mode = 'drag'; beginConstraint(); }
    }, 220);
    else beginConstraint();
  });
  card.addEventListener('pointermove', event => {
    if (!drag || drag.card !== card) return;
    if (drag.mode === 'pending') {
      const dx = event.clientX - drag.lastPointerX;
      const dy = event.clientY - drag.lastPointerY;
      if (Math.hypot(dx, dy) < 8) { drag.lastPointerX = event.clientX; drag.lastPointerY = event.clientY; return; }
      clearTimeout(drag.timer);
      if (Math.abs(dy) > Math.abs(dx) * .9) drag.mode = 'scroll';
      else { drag.mode = 'drag'; beginConstraint(); }
    }
    if (drag.mode === 'scroll') {
      window.scrollBy(0, drag.lastPointerY - event.clientY);
      drag.lastPointerY = event.clientY;
      return;
    }
    const rect = list.getBoundingClientRect();
    const elapsed = Math.max(8, event.timeStamp - drag.lastTime);
    const x = Math.max(0, Math.min(list.clientWidth, event.clientX - rect.left));
    const y = Math.max(0, Math.min(stageHeight, event.clientY - rect.top));
    drag.vx = Math.max(-22, Math.min(22, (x - drag.pointerX) / elapsed * STEP_MS));
    drag.vy = Math.max(-22, Math.min(22, (y - drag.pointerY) / elapsed * STEP_MS));
    drag.pointerX = x; drag.pointerY = y; drag.lastTime = event.timeStamp;
    drag.lastPointerX = event.clientX; drag.lastPointerY = event.clientY;
    if (drag.constraint) drag.constraint.pointA = { x, y };
    if (reducedMotion.matches) {
      Body.setPosition(body, { x: x + drag.offsetX, y: y + drag.offsetY });
      containBody(body);
      paint(card, body);
    }
    startPhysics();
  });
  const endDrag = () => { if (drag?.card === card) clearDrag({ fling: true }); };
  card.addEventListener('pointerup', endDrag);
  card.addEventListener('pointercancel', endDrag);
  card.addEventListener('lostpointercapture', endDrag);
  card.addEventListener('keydown', event => {
    const moves = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] };
    if (!moves[event.key]) return;
    event.preventDefault(); const [dx, dy] = moves[event.key];
    const x = Math.max(card.offsetWidth / 2, Math.min(list.clientWidth - card.offsetWidth / 2, body.position.x + dx));
    const y = Math.max(card.offsetHeight / 2, Math.min(stageHeight - card.offsetHeight / 2, body.position.y + dy));
    Sleeping.set(body, false); Body.setPosition(body, { x, y });
    containBody(body); Body.setVelocity(body, { x: dx / 5, y: dy / 5 }); startPhysics();
  });
}
function render(items) {
  badge.textContent = `${items.length} ${items.length === 1 ? 'question' : 'questions'}`;
  const oldIds = new Set(bodies.keys());
  const addedIds = new Set(items.map(item => String(item.id)).filter(id => !oldIds.has(id)));
  clearDrag();
  list.replaceChildren();
  const currentIds = new Set(items.map(item => String(item.id)));
  for (const [id, body] of bodies) {
    if (!currentIds.has(id)) { Composite.remove(engine.world, body); bodies.delete(id); }
  }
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
    const body = bodies.get(id);
    if (body) paint(article, body);
    // Bind after layout creates or reuses the body; initialized below.
    article._questionItem = item;
  }
  requestAnimationFrame(() => {
    layoutJar({ addedIds });
    for (const card of cardList()) {
      const body = bodies.get(card.dataset.questionId);
      if (body && !card._dragReady) { makeDraggable(card, body); card._dragReady = true; }
    }
  });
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
window.addEventListener('resize', () => layoutJar({ rebuild: true }), { passive: true });
document.fonts?.addEventListener('loadingdone', () => layoutJar({ rebuild: true }));
document.addEventListener('visibilitychange', () => { if (document.hidden) stopPhysics(); else startPhysics(); });
reducedMotion.addEventListener?.('change', () => { if (reducedMotion.matches) stopPhysics(); else startPhysics(); });
load().catch(error => {
  badge.textContent = 'Unavailable'; list.style.height = '';
  const empty = document.createElement('p'); empty.className = 'empty-state'; empty.textContent = error.message; list.replaceChildren(empty);
});
