'use strict';
const form = document.getElementById('ask-form');
const question = document.getElementById('question');
const count = document.getElementById('count');
const message = document.getElementById('form-message');
const list = document.getElementById('question-list');
const badge = document.getElementById('question-count');
const labels = { delivered: 'Delivered', seen: 'Seen', answered: 'Answered', rejected: 'Rejected' };

async function readJson(response) {
  const body = await response.text();
  try { return JSON.parse(body); }
  catch { throw new Error(`The server returned a non-JSON response (HTTP ${response.status}). Please try again later.`); }
}
function dateLabel(value) { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value)); }
function dropIn(card, index) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !card.animate) return;
  const drift = Math.round((Math.random() - 0.5) * 110);
  const spin = Math.round((Math.random() - 0.5) * 22);
  card.animate([
    { transform: `translate3d(${drift}px,-105vh,0) rotate(${spin}deg)`, opacity: 0, offset: 0 },
    { transform: `translate3d(${drift * .45}px,12px,0) rotate(${spin * .6}deg)`, opacity: 1, offset: .72 },
    { transform: `translate3d(${drift * .2}px,-5px,0) rotate(${spin * .25}deg)`, offset: .84 },
    { transform: 'translate3d(0,2px,0) rotate(0deg)', offset: .93 },
    { transform: 'none', offset: 1 },
  ], { duration: 900 + Math.random() * 520, delay: Math.min(index * 65, 450), easing: 'cubic-bezier(.2,.7,.25,1)' });
}
function render(items) {
  badge.textContent = `${items.length} ${items.length === 1 ? 'question' : 'questions'}`;
  const previousIds = new Set([...list.children].map((card) => card.dataset.questionId));
  list.replaceChildren();
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No questions yet. You could be the first to ask.';
    list.append(empty);
    return;
  }
  for (const item of items) {
    const article = document.createElement('article');
    article.className = 'question-card';
    article.dataset.questionId = item.id;
    const meta = document.createElement('div');
    meta.className = 'question-meta';
    const who = document.createElement('span');
    who.textContent = item.name || 'Anonymous';
    const date = document.createElement('time');
    date.dateTime = item.createdAt;
    date.textContent = dateLabel(item.createdAt);
    meta.append(who, date);
    const body = document.createElement('p');
    body.className = 'question-body';
    body.textContent = item.question;
    const status = document.createElement('span');
    status.className = `status status-${item.status}`;
    status.textContent = labels[item.status] || 'Delivered';
    article.append(meta, body, status);
    list.append(article);
    if (!previousIds.has(item.id)) dropIn(article, list.children.length - 1);
  }
}
async function load() {
  const response = await fetch('/api/questions');
  const data = await readJson(response);
  if (!response.ok) throw new Error(data.error || `Could not load questions (HTTP ${response.status}).`);
  render(data.questions);
}
question.addEventListener('input', () => { count.textContent = `${question.value.length} / 1200`; });
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  message.textContent = 'Sending…';
  try {
    const response = await fetch('/api/questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'submit', name: form.elements.name.value, question: question.value }),
    });
    const data = await readJson(response);
    if (!response.ok) throw new Error(data.error || 'Could not send your question.');
    form.reset();
    count.textContent = '0 / 1200';
    message.textContent = 'Your question has been delivered. Thanks for asking.';
    await load();
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
load().catch((error) => {
  badge.textContent = 'Unavailable';
  const empty = document.createElement('p');
  empty.className = 'empty-state';
  empty.textContent = error.message;
  list.replaceChildren(empty);
});
