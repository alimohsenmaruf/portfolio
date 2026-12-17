'use strict';
const form = document.getElementById('ask-form');
const question = document.getElementById('question');
const count = document.getElementById('count');
const message = document.getElementById('form-message');
const board = document.getElementById('question-list');
const viewport = document.getElementById('board-viewport');
const badge = document.getElementById('question-count');
const zoomLabel = document.getElementById('zoom-level');
const labels = { delivered: 'Delivered', seen: 'Seen', answered: 'Answered', rejected: 'Rejected' };
const positions = new Map();
const pointers = new Map();
let boardWidth = 0, boardHeight = 0;
let scale = 1, panX = 0, panY = 0, gesture = null;
let initialOverviewApplied = false;
const minScale = .55, maxScale = 2.5;
const boardHint = document.getElementById('board-hint');

async function readJson(response) {
  const body = await response.text();
  try { return JSON.parse(body); }
  catch { throw new Error(`The server returned a non-JSON response (HTTP ${response.status}). Please try again later.`); }
}
function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Recently' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}
function cardList() { return [...board.querySelectorAll('.question-card')]; }
function applyView() {
  board.style.transform = `translate3d(${panX.toFixed(2)}px,${panY.toFixed(2)}px,0) scale(${scale.toFixed(3)})`;
  viewport.style.setProperty('--dot-size', `${16 * scale}px`);
  viewport.style.setProperty('--dots-x', `${panX.toFixed(2)}px`);
  viewport.style.setProperty('--dots-y', `${panY.toFixed(2)}px`);
  zoomLabel.textContent = `${Math.round(scale * 100)}%`;
}
function zoomAt(nextScale, cx = viewport.clientWidth / 2, cy = viewport.clientHeight / 2) {
  const next = Math.max(minScale, Math.min(maxScale, nextScale));
  const boardX = (cx - panX) / scale, boardY = (cy - panY) / scale;
  scale = next;
  panX = cx - boardX * scale; panY = cy - boardY * scale;
  applyView();
}
function overlaps(x, y, w, h, card, gap) {
  const p = positions.get(card.dataset.questionId);
  return p && x < p.x + card.offsetWidth + gap && x + w + gap > p.x && y < p.y + card.offsetHeight + gap && y + h + gap > p.y;
}
function moveCardSafely(card, targetX, targetY) {
  const id = card.dataset.questionId, pos = positions.get(id);
  const others = cardList().filter(other => other !== card);
  const dx = targetX - pos.x, dy = targetY - pos.y;
  const steps = Math.min(160, Math.max(1, Math.ceil(Math.hypot(dx, dy) / 10)));
  let x = pos.x, y = pos.y;
  for (let step = 1; step <= steps; step++) {
    const nextX = pos.x + dx * step / steps, nextY = pos.y + dy * step / steps;
    if (others.some(other => overlaps(nextX, nextY, card.offsetWidth, card.offsetHeight, other, 7))) break;
    x = nextX; y = nextY;
  }
  pos.x = x; pos.y = y;
  card.style.left = `${x}px`; card.style.top = `${y}px`;
}
function moveCard(card, targetX, targetY) {
  const pos = positions.get(card.dataset.questionId);
  pos.x = Math.max(8, Math.min(boardWidth - card.offsetWidth - 8, targetX));
  pos.y = Math.max(8, targetY);
  card.style.left = `${pos.x}px`;
  card.style.top = `${pos.y}px`;
  boardHeight = Math.max(boardHeight, pos.y + card.offsetHeight + 16);
  board.style.height = `${boardHeight}px`;
}
function cardSpan(card, cols) {
  const length = [...(card.querySelector('.question-body')?.textContent || '')].length;
  const span = length > 480 ? (cols >= 4 ? 3 : cols >= 3 ? 2 : 1) : length > 180 && cols >= 3 ? 2 : 1;
  card.dataset.span = String(span);
  return span;
}
function syncCardPreviews(cards = cardList()) {
  for (const card of cards) {
    const toggle = card.querySelector('.question-expand');
    if (!toggle) continue;
    const expanded = card.dataset.expanded === 'true';
    card.classList.toggle('is-collapsed', !expanded);
    toggle.textContent = expanded ? 'Show less' : 'Read full message';
    toggle.setAttribute('aria-expanded', String(expanded));
  }
}
function findOpenSpot(card, cards, cols, slotWidth, gap) {
  const topInset = 64;
  const span = Number(card.dataset.span) || 1;
  const xs = Array.from({ length: cols - span + 1 }, (_, col) => gap + col * slotWidth);
  const ys = [topInset];
  for (const other of cards) {
    if (other === card) continue;
    const p = positions.get(other.dataset.questionId);
    if (p) ys.push(p.y + other.offsetHeight + gap);
  }
  ys.sort((a, b) => a - b);
  for (const y of ys) {
    for (const x of xs) {
      if (!cards.some(other => other !== card && overlaps(x, y, card.offsetWidth, card.offsetHeight, other, gap * .55))) return { x, y };
    }
  }
  const lowest = cards.reduce((bottom, other) => {
    const p = positions.get(other.dataset.questionId);
    return p ? Math.max(bottom, p.y + other.offsetHeight) : bottom;
  }, topInset);
  return { x: gap, y: lowest + gap };
}
function arrangeBoard({ reflow = false } = {}) {
  const cards = cardList();
  syncCardPreviews(cards);
  const width = Math.max(1, viewport.clientWidth);
  if (!cards.length) {
    boardWidth = width; boardHeight = viewport.clientHeight;
    board.style.width = `${boardWidth}px`; board.style.height = `${boardHeight}px`;
    applyView(); return;
  }
  const widthChanged = boardWidth > 0 && Math.abs(width - boardWidth) > 1;
  reflow = reflow || widthChanged || positions.size === 0;
  boardWidth = width;
  const gap = width < 520 ? 11 : 16;
  const minCardWidth = width < 520 ? 124 : 205;
  const cols = Math.max(1, Math.min(6, Math.floor(width / (minCardWidth + gap))));
  const slotWidth = width / cols;
  cards.forEach(card => {
    const span = cardSpan(card, cols);
    card.style.width = `${Math.max(1, Math.floor(slotWidth * span - gap * 1.35))}px`;
  });
  const topInset = 64;
  if (reflow) positions.clear();
  if (reflow) {
    cards.forEach(card => {
      positions.set(card.dataset.questionId, findOpenSpot(card, cards, cols, slotWidth, gap));
    });
  } else {
    for (const card of cards) {
      if (!positions.has(card.dataset.questionId)) {
        positions.set(card.dataset.questionId, findOpenSpot(card, cards, cols, slotWidth, gap));
      }
    }
  }
  let lowest = 0;
  for (const card of cards) {
    const p = positions.get(card.dataset.questionId);
    card.style.left = `${p.x}px`; card.style.top = `${p.y}px`;
    lowest = Math.max(lowest, p.y + card.offsetHeight);
  }
  boardHeight = Math.max(viewport.clientHeight, lowest + gap);
  board.style.width = `${boardWidth}px`; board.style.height = `${boardHeight}px`;
  applyView();
}
function fitOverview() {
  const cards = cardList();
  if (!cards.length) {
    scale = 1; panX = 0; panY = 0; applyView(); return;
  }
  const width = viewport.clientWidth;
  const gap = width < 520 ? 11 : 16;
  const minCardWidth = width < 520 ? 124 : 205;
  const cols = Math.max(1, Math.min(6, Math.floor(width / (minCardWidth + gap))));
  const targetCards = width < 520 ? 6 : cols * 3;
  const preview = cards.slice(0, targetCards);
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const card of preview) {
    const p = positions.get(card.dataset.questionId);
    left = Math.min(left, p.x); top = Math.min(top, p.y);
    right = Math.max(right, p.x + card.offsetWidth); bottom = Math.max(bottom, p.y + card.offsetHeight);
  }
  const contentWidth = right - left + 36, contentHeight = bottom - top + 36;
  const fitted = Math.min(1, (viewport.clientWidth - 36) / contentWidth, (viewport.clientHeight - 42) / contentHeight);
  const overviewFloor = width < 520 ? minScale : .68;
  const overviewCap = width < 520 ? .84 : .92;
  scale = Math.max(overviewFloor, cards.length > targetCards ? Math.min(overviewCap, fitted) : fitted);
  panX = (viewport.clientWidth - (left + right) * scale) / 2;
  panY = (viewport.clientHeight - (top + bottom) * scale) / 2;
  applyView();
}
function dismissHint() {
  boardHint?.classList.add('is-gone');
}
function bindCard(card) {
  card.tabIndex = 0;
  card.setAttribute('aria-label', 'Question card. Drag to move. Use arrow keys to move it.');
  card.addEventListener('keydown', event => {
    const moves = { ArrowLeft: [-18, 0], ArrowRight: [18, 0], ArrowUp: [0, -18], ArrowDown: [0, 18] };
    if (!moves[event.key]) return;
    event.preventDefault();
    const p = positions.get(card.dataset.questionId), [dx, dy] = moves[event.key];
    moveCardSafely(card, p.x + dx, p.y + dy);
  });
}
function render(items) {
  badge.textContent = `${items.length} ${items.length === 1 ? 'question' : 'questions'}`;
  const ids = new Set(items.map(item => String(item.id)));
  for (const id of positions.keys()) if (!ids.has(id)) positions.delete(id);
  board.replaceChildren();
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state'; empty.textContent = 'No questions yet. You could be the first to ask.';
    board.append(empty); arrangeBoard(); return;
  }
  for (const item of items) {
    const card = document.createElement('article');
    card.className = 'question-card'; card.dataset.questionId = String(item.id);
    const meta = document.createElement('div'); meta.className = 'question-meta';
    const who = document.createElement('span'); who.textContent = item.name || 'Anonymous';
    const date = document.createElement('time'); date.dateTime = item.createdAt; date.textContent = dateLabel(item.createdAt);
    meta.append(who, date);
    const body = document.createElement('p'); body.className = 'question-body'; body.textContent = item.question;
    const status = document.createElement('span'); status.className = `status status-${item.status}`; status.textContent = labels[item.status] || 'Delivered';
    card.append(meta, body);
    if ([...item.question].length > 180) {
      card.dataset.expanded = 'false';
      const toggle = document.createElement('button');
      toggle.type = 'button'; toggle.className = 'question-expand'; toggle.textContent = 'Read full message';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.addEventListener('pointerdown', event => event.stopPropagation());
      toggle.addEventListener('click', () => {
        card.dataset.expanded = String(card.dataset.expanded !== 'true');
        syncCardPreviews([card]);
        requestAnimationFrame(() => arrangeBoard({ reflow: true }));
      });
      card.append(toggle);
    }
    card.append(status); board.append(card); bindCard(card);
  }
  requestAnimationFrame(() => {
    arrangeBoard({ reflow: boardWidth > 0 && Math.abs(viewport.clientWidth - boardWidth) > 1 });
    if (!initialOverviewApplied) {
      fitOverview();
      initialOverviewApplied = true;
    }
  });
}
function point(event) {
  const rect = viewport.getBoundingClientRect();
  return { x: event.clientX - rect.left - viewport.clientLeft, y: event.clientY - rect.top - viewport.clientTop };
}
function startPinch() {
  if (gesture?.type === 'card') gesture.card.classList.remove('is-dragging');
  if (gesture?.type === 'pan') viewport.classList.remove('is-panning');
  const ids = [...pointers.keys()].slice(-2);
  const [a, b] = ids.map(id => pointers.get(id));
  const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
  gesture = { type: 'pinch', ids, distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale, anchorX: (midX - panX) / scale, anchorY: (midY - panY) / scale };
}
viewport.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  if (event.target.closest?.('.board-tools, .board-hint')) return;
  dismissHint();
  event.preventDefault(); viewport.setPointerCapture(event.pointerId);
  const p = point(event); pointers.set(event.pointerId, { ...p, type: event.pointerType });
  if (pointers.size >= 2 && [...pointers.values()].filter(pointer => pointer.type === 'touch').length >= 2) {
    startPinch(); return;
  }
  const card = event.target.closest?.('.question-card');
  if (card) {
    const boardPoint = { x: (p.x - panX) / scale, y: (p.y - panY) / scale };
    const pos = positions.get(card.dataset.questionId);
    gesture = { type: 'card', id: event.pointerId, card, offsetX: boardPoint.x - pos.x, offsetY: boardPoint.y - pos.y };
    card.classList.add('is-dragging');
  } else {
    gesture = { type: 'pan', id: event.pointerId, lastX: p.x, lastY: p.y };
    viewport.classList.add('is-panning');
  }
});
viewport.addEventListener('pointermove', event => {
  if (!pointers.has(event.pointerId)) return;
  const p = point(event); pointers.set(event.pointerId, { ...p, type: event.pointerType });
  if (pointers.size >= 2 && [...pointers.values()].filter(pointer => pointer.type === 'touch').length >= 2) {
    if (gesture?.type !== 'pinch') startPinch();
    const [a, b] = gesture.ids.map(id => pointers.get(id));
    if (!a || !b) return;
    const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
    scale = Math.max(minScale, Math.min(maxScale, gesture.scale * (Math.hypot(a.x - b.x, a.y - b.y) / gesture.distance)));
    panX = midX - gesture.anchorX * scale; panY = midY - gesture.anchorY * scale;
    applyView(); return;
  }
  if (!gesture || gesture.id !== event.pointerId) return;
  if (gesture.type === 'pan') {
    panX += p.x - gesture.lastX; panY += p.y - gesture.lastY;
    gesture.lastX = p.x; gesture.lastY = p.y; applyView();
  } else if (gesture.type === 'card') {
    const x = (p.x - panX) / scale - gesture.offsetX;
    const y = (p.y - panY) / scale - gesture.offsetY;
    moveCard(gesture.card, x, y);
  }
});
function endPointer(event) {
  pointers.delete(event.pointerId);
  if (gesture?.type === 'card' && gesture.id === event.pointerId) {
    gesture.card.classList.remove('is-dragging');
    settleCard(gesture.card);
  }
  if (gesture?.type === 'pan' && gesture.id === event.pointerId) viewport.classList.remove('is-panning');
  if (gesture?.type === 'pinch' && pointers.size < 2) gesture = null;
  else if (gesture?.id === event.pointerId) gesture = null;
}
function settleCard(card) {
  const pos = positions.get(card.dataset.questionId);
  const others = cardList().filter(other => other !== card);
  const isOverlapping = others.some(other => overlaps(pos.x, pos.y, card.offsetWidth, card.offsetHeight, other, 4));
  if (isOverlapping) {
    const width = viewport.clientWidth;
    const gap = width < 520 ? 11 : 16;
    const minCardWidth = width < 520 ? 124 : 205;
    const cols = Math.max(1, Math.min(6, Math.floor(width / (minCardWidth + gap))));
    const slotWidth = width / cols;
    const spot = findOpenSpot(card, cardList(), cols, slotWidth, gap);
    pos.x = spot.x;
    pos.y = spot.y;
    card.style.left = `${pos.x}px`;
    card.style.top = `${pos.y}px`;
  }
  const lowest = cardList().reduce((bottom, item) => {
    const itemPos = positions.get(item.dataset.questionId);
    return itemPos ? Math.max(bottom, itemPos.y + item.offsetHeight) : bottom;
  }, viewport.clientHeight);
  boardHeight = Math.max(viewport.clientHeight, lowest + 16);
  board.style.height = `${boardHeight}px`;
}
viewport.addEventListener('pointerup', endPointer);
viewport.addEventListener('pointercancel', endPointer);
for (const [id, factor] of [['zoom-in', 1.2], ['zoom-out', 1 / 1.2]]) {
  document.getElementById(id).addEventListener('click', () => { dismissHint(); zoomAt(scale * factor); });
}
document.getElementById('zoom-reset').addEventListener('click', () => { dismissHint(); fitOverview(); });
document.getElementById('dismiss-hint').addEventListener('click', dismissHint);
if ('IntersectionObserver' in window) {
  const hintObserver = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      boardHint?.classList.add('is-visible');
      window.setTimeout(dismissHint, 13000);
      hintObserver.disconnect();
    }
  }, { threshold: .2 });
  hintObserver.observe(viewport);
} else {
  boardHint?.classList.add('is-visible');
  window.setTimeout(dismissHint, 13000);
}
viewport.addEventListener('wheel', event => {
  if (event.target.closest?.('.board-tools')) return;
  dismissHint();
  const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
  const dx = event.deltaX * multiplier, dy = event.deltaY * multiplier;
  if (event.ctrlKey || event.metaKey || Math.abs(dy) >= Math.abs(dx)) {
    if (!dy) return;
    event.preventDefault();
    const p = point(event);
    const factor = Math.max(.75, Math.min(1.35, Math.exp(-dy * .0014)));
    zoomAt(scale * factor, p.x, p.y);
  } else {
    event.preventDefault();
    panX -= dx; applyView();
  }
}, { passive: false });
function resetGesture() {
  if (gesture?.type === 'card') gesture.card.classList.remove('is-dragging');
  if (gesture?.type === 'pan') viewport.classList.remove('is-panning');
  pointers.clear(); gesture = null;
}
window.addEventListener('resize', () => { resetGesture(); arrangeBoard({ reflow: true }); }, { passive: true });
document.fonts?.addEventListener('loadingdone', () => { resetGesture(); arrangeBoard({ reflow: true }); });
question.addEventListener('input', () => { count.textContent = `${question.value.length} / 1200`; });
form.addEventListener('submit', async event => {
  event.preventDefault(); const button = form.querySelector('button'); button.disabled = true; message.textContent = 'Sending…';
  try {
    const response = await fetch('/api/questions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'submit', name: form.elements.name.value, question: question.value, website: form.elements.website.value }) });
    const data = await readJson(response); if (!response.ok) throw new Error(data.error || 'Could not send your question.');
    form.reset(); count.textContent = '0 / 1200'; message.textContent = 'Your question has been delivered. Thanks for asking.'; await load();
  } catch (error) { message.textContent = error.message; }
  finally { button.disabled = false; }
});
async function load() {
  const response = await fetch('/api/questions'); const data = await readJson(response);
  if (!response.ok) throw new Error(data.error || `Could not load questions (HTTP ${response.status}).`);
  render(Array.isArray(data.questions) ? data.questions : []);
}
load().catch(error => {
  badge.textContent = 'Unavailable';
  const empty = document.createElement('p'); empty.className = 'empty-state'; empty.textContent = error.message;
  board.replaceChildren(empty); arrangeBoard();
});
