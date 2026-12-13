'use strict';
const form = document.getElementById('ask-form');
const question = document.getElementById('question');
const count = document.getElementById('count');
const message = document.getElementById('form-message');
const list = document.getElementById('question-list');
const badge = document.getElementById('question-count');
const labels = { delivered: 'Delivered', seen: 'Seen', answered: 'Answered', rejected: 'Rejected' };
const bodies = new Map();
let frame = 0;
let previousFrame = 0;
let drag = null;
let stageHeight = 460;

async function readJson(response) {
  const body = await response.text();
  try { return JSON.parse(body); }
  catch { throw new Error(`The server returned a non-JSON response (HTTP ${response.status}). Please try again later.`); }
}
function dateLabel(value) { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value)); }
function stageLayout() {
  const cards = [...list.querySelectorAll('.question-card')];
  if (!cards.length) { list.style.height = ''; return; }
  const width = list.clientWidth;
  const columns = Math.max(1, Math.floor(width / 280));
  const rows = Math.ceil(cards.length / columns);
  stageHeight = Math.max(460, rows * 255 + 150);
  list.style.height = `${stageHeight}px`;
  const cardWidth = Math.min(300, Math.max(220, Math.floor((width - 24 * columns) / columns)));
  cards.forEach((card, index) => {
    const body = bodies.get(card.dataset.questionId);
    card.style.width = `${Math.min(cardWidth, width - 20)}px`;
    const x = Math.max(8, Math.random() * Math.max(1, width - card.offsetWidth - 16));
    const y = -card.offsetHeight - Math.random() * (stageHeight * .45) - Math.min(index * 13, 200);
    body.x = x; body.y = y; body.vx = (Math.random() - .5) * 150; body.vy = 0;
    body.angle = (Math.random() - .5) * 0.08; body.spin = (Math.random() - .5) * .35;
    body.dragging = false; body.sleeping = false;
    paint(card, body);
  });
  startPhysics();
}
function paint(card, body) {
  card.style.transform = `translate3d(${body.x}px,${body.y}px,0) rotate(${body.angle}rad)`;
}
function startPhysics() {
  if (!frame) { previousFrame = 0; frame = requestAnimationFrame(step); }
}
function step(time) {
  const dt = Math.min((time - (previousFrame || time)) / 1000, .032);
  previousFrame = time;
  const cards = [...list.querySelectorAll('.question-card')];
  const width = list.clientWidth;
  let moving = false;
  for (const card of cards) {
    const body = bodies.get(card.dataset.questionId);
    if (body.dragging) { moving = true; continue; }
    if (body.sleeping) continue;
    const w = card.offsetWidth, h = card.offsetHeight;
    body.vy += 1750 * dt;
    body.vx *= Math.pow(.995, dt * 60);
    body.spin *= Math.pow(.992, dt * 60);
    body.x += body.vx * dt; body.y += body.vy * dt; body.angle += body.spin * dt;
    if (body.x < 0) { body.x = 0; body.vx = Math.abs(body.vx) * .42; body.spin += .12; }
    if (body.x + w > width) { body.x = width - w; body.vx = -Math.abs(body.vx) * .42; body.spin -= .12; }
    if (body.y + h > stageHeight) {
      body.y = stageHeight - h;
      if (Math.abs(body.vy) > 80) { body.vy = -body.vy * .28; body.vx += body.spin * 35; body.spin *= .48; }
      else { body.vy = 0; body.vx *= .88; body.spin *= .85; }
    }
    paint(card, body);
  }
  // Resolve card-to-card contacts as simple rigid rectangles with a little energy loss.
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
    const a = bodies.get(cards[i].dataset.questionId), b = bodies.get(cards[j].dataset.questionId);
    if (a.dragging || b.dragging) continue;
    const aw = cards[i].offsetWidth, ah = cards[i].offsetHeight, bw = cards[j].offsetWidth, bh = cards[j].offsetHeight;
    const ox = Math.min(a.x + aw, b.x + bw) - Math.max(a.x, b.x);
    const oy = Math.min(a.y + ah, b.y + bh) - Math.max(a.y, b.y);
    if (ox <= 0 || oy <= 0) continue;
    if (ox < oy) {
      const dir = a.x + aw / 2 < b.x + bw / 2 ? -1 : 1;
      const total = a.dragging ? 0 : b.dragging ? 1 : .5;
      a.x += dir * ox * total; b.x -= dir * ox * (1-total);
      const relative = (a.vx - b.vx) * dir;
      if (relative > 0) { a.vx -= dir * relative * .62 * (1-total); b.vx += dir * relative * .62 * total; }
    } else {
      const dir = a.y + ah / 2 < b.y + bh / 2 ? -1 : 1;
      a.y += dir * oy * .5; b.y -= dir * oy * .5;
      const relative = (a.vy - b.vy) * dir;
      if (relative > 0) { a.vy -= dir * relative * .58; b.vy += dir * relative * .58; }
    }
    paint(cards[i], a); paint(cards[j], b);
    a.sleeping = false; b.sleeping = false;
  }
  for (const card of cards) {
    const body = bodies.get(card.dataset.questionId);
    if (!body.dragging && body.y + card.offsetHeight >= stageHeight - 1 && Math.abs(body.vx) < 5 && Math.abs(body.vy) < 5 && Math.abs(body.spin) < .04) body.sleeping = true;
    if (!body.sleeping) moving = true;
  }
  if (moving) frame = requestAnimationFrame(step);
  else { frame = 0; previousFrame = 0; }
}
function makeDraggable(card, body) {
  card.tabIndex = 0;
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', 'Question card. Drag to move. Use arrow keys to move it.');
  card.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault(); card.setPointerCapture(event.pointerId);
    const rect = list.getBoundingClientRect();
    drag = { body, card, pointerId: event.pointerId, dx: event.clientX - rect.left - body.x, dy: event.clientY - rect.top - body.y, lastX: body.x, lastY: body.y, lastTime: performance.now() };
    body.dragging = true; body.sleeping = false; card.classList.add('is-dragging'); startPhysics();
  });
  card.addEventListener('pointermove', (event) => {
    if (!drag || drag.card !== card) return;
    const rect = list.getBoundingClientRect(); const now = performance.now(); const elapsed = Math.max(1, now - drag.lastTime);
    const x = Math.max(0, Math.min(list.clientWidth - card.offsetWidth, event.clientX - rect.left - drag.dx));
    const y = Math.max(0, Math.min(stageHeight - card.offsetHeight, event.clientY - rect.top - drag.dy));
    body.vx = (x - drag.lastX) / elapsed * 1000; body.vy = (y - drag.lastY) / elapsed * 1000;
    body.x = x; body.y = y; body.angle = Math.max(-.16, Math.min(.16, body.vx / 2500));
    drag.lastX = x; drag.lastY = y; drag.lastTime = now; paint(card, body);
  });
  const endDrag = () => {
    if (!drag || drag.card !== card) return;
    body.dragging = false; card.classList.remove('is-dragging'); drag = null; startPhysics();
  };
  card.addEventListener('pointerup', endDrag); card.addEventListener('pointercancel', endDrag);
  card.addEventListener('keydown', (event) => {
    const moves = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] };
    if (!moves[event.key]) return;
    event.preventDefault(); const [dx, dy] = moves[event.key];
    body.x = Math.max(0, Math.min(list.clientWidth - card.offsetWidth, body.x + dx));
    body.y = Math.max(0, Math.min(stageHeight - card.offsetHeight, body.y + dy));
    body.vx = dx * 3; body.vy = dy * 3; body.sleeping = false; paint(card, body); startPhysics();
  });
}
function render(items) {
  badge.textContent = `${items.length} ${items.length === 1 ? 'question' : 'questions'}`;
  list.replaceChildren(); bodies.clear();
  if (!items.length) {
    list.style.height = '';
    const empty = document.createElement('p'); empty.className = 'empty-state';
    empty.textContent = 'No questions yet. You could be the first to ask.'; list.append(empty); return;
  }
  for (const item of items) {
    const article = document.createElement('article'); article.className = 'question-card'; article.dataset.questionId = item.id;
    const meta = document.createElement('div'); meta.className = 'question-meta';
    const who = document.createElement('span'); who.textContent = item.name || 'Anonymous';
    const date = document.createElement('time'); date.dateTime = item.createdAt; date.textContent = dateLabel(item.createdAt);
    meta.append(who, date);
    const bodyText = document.createElement('p'); bodyText.className = 'question-body'; bodyText.textContent = item.question;
    const status = document.createElement('span'); status.className = `status status-${item.status}`; status.textContent = labels[item.status] || 'Delivered';
    article.append(meta, bodyText, status); list.append(article);
    const body = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, spin: 0, dragging: false, sleeping: false };
    bodies.set(item.id, body); makeDraggable(article, body);
  }
  requestAnimationFrame(stageLayout);
}
async function load() {
  const response = await fetch('/api/questions'); const data = await readJson(response);
  if (!response.ok) throw new Error(data.error || `Could not load questions (HTTP ${response.status}).`);
  render(data.questions);
}
question.addEventListener('input', () => { count.textContent = `${question.value.length} / 1200`; });
form.addEventListener('submit', async (event) => {
  event.preventDefault(); const button = form.querySelector('button'); button.disabled = true; message.textContent = 'Sending…';
  try {
    const response = await fetch('/api/questions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'submit', name: form.elements.name.value, question: question.value }) });
    const data = await readJson(response); if (!response.ok) throw new Error(data.error || 'Could not send your question.');
    form.reset(); count.textContent = '0 / 1200'; message.textContent = 'Your question has been delivered. Thanks for asking.'; await load();
  } catch (error) { message.textContent = error.message; }
  finally { button.disabled = false; }
});
window.addEventListener('resize', () => { if (list.querySelector('.question-card')) stageLayout(); }, { passive: true });
load().catch((error) => {
  badge.textContent = 'Unavailable'; const empty = document.createElement('p'); empty.className = 'empty-state'; empty.textContent = error.message; list.replaceChildren(empty);
});
