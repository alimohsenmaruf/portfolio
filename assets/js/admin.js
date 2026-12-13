'use strict';
const login = document.getElementById('login-form');
const password = login.elements.password;
const message = document.getElementById('login-message');
const inbox = document.getElementById('admin-inbox');
const loginCard = document.querySelector('.admin-login');
const introCard = document.querySelector('.admin-shell .ask-head');
const rows = document.getElementById('admin-list');
const count = document.getElementById('admin-count');
const exportMessage = document.getElementById('export-message');
let key = '';
let allItems = [];
const labels = { delivered: 'Delivered', seen: 'Seen', answered: 'Answered', rejected: 'Rejected' };

async function readJson(response) {
  const body = await response.text();
  try { return JSON.parse(body); }
  catch { throw new Error(`The server returned a non-JSON response (HTTP ${response.status}). Please check the Plesk API route.`); }
}
function dateLabel(value) { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)); }
function render(items) {
  allItems = items;
  count.textContent = `${items.length} ${items.length === 1 ? 'question' : 'questions'}`;
  rows.replaceChildren();
  if (!items.length) {
    const row = document.createElement('tr');
    const empty = document.createElement('td');
    empty.colSpan = 5;
    empty.className = 'admin-empty';
    empty.textContent = 'No questions have arrived yet.';
    row.append(empty);
    rows.append(row);
    return;
  }
  for (const item of items) {
    const row = document.createElement('tr');
    const questionCell = document.createElement('th');
    questionCell.scope = 'row';
    questionCell.className = 'admin-question';
    const fromCell = document.createElement('td');
    const who = document.createElement('span');
    who.textContent = item.name || 'Anonymous';
    fromCell.append(who);
    const dateCell = document.createElement('td');
    const date = document.createElement('time');
    date.dateTime = item.createdAt;
    date.textContent = dateLabel(item.createdAt);
    dateCell.append(date);
    questionCell.textContent = item.question;
    const statusCell = document.createElement('td');
    const select = document.createElement('select');
    select.setAttribute('aria-label', `Status for question from ${who.textContent}`);
    for (const [value, label] of Object.entries(labels)) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      option.selected = value === item.status;
      select.append(option);
    }
    select.className = `status-${item.status}`;
    statusCell.append(select);
    const actionsCell = document.createElement('td');
    actionsCell.className = 'admin-actions-cell';
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'delete-question';
    deleteButton.textContent = 'Delete';
    deleteButton.setAttribute('aria-label', `Delete question from ${who.textContent}`);
    select.addEventListener('change', async () => {
      select.disabled = true;
      try {
        const response = await fetch('/api/questions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'status', id: item.id, status: select.value }),
        });
        const data = await readJson(response);
        if (!response.ok) throw new Error(data.error || 'Could not update status.');
        select.className = `status-${select.value}`;
        exportMessage.textContent = '';
        await load();
      } catch (error) {
        exportMessage.textContent = error.message;
        select.value = item.status;
        select.className = `status-${item.status}`;
      } finally {
        select.disabled = false;
      }
    });
    deleteButton.addEventListener('click', async () => {
      if (!window.confirm('Delete this question permanently?')) return;
      deleteButton.disabled = true;
      exportMessage.textContent = '';
      try {
        const response = await fetch('/api/questions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', id: item.id }),
        });
        const data = await readJson(response);
        if (!response.ok) throw new Error(data.error || 'Could not delete question.');
        await load();
        exportMessage.textContent = 'Question deleted.';
      } catch (error) {
        exportMessage.textContent = error.message;
        deleteButton.disabled = false;
      }
    });
    actionsCell.append(deleteButton);
    row.append(questionCell, fromCell, dateCell, statusCell, actionsCell);
    rows.append(row);
  }
}
async function load() {
  const response = await fetch('/api/questions?admin=1', {
    headers: { 'X-Admin-Password': key },
    credentials: 'same-origin',
  });
  const data = await readJson(response);
  if (!response.ok) throw new Error(data.error || `Could not load inbox (HTTP ${response.status}).`);
  render(data.questions);
}
function jsonText() { return JSON.stringify(allItems, null, 2); }
document.getElementById('export-json').addEventListener('click', () => {
  const blob = new Blob([jsonText()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `questions-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  exportMessage.textContent = 'JSON file downloaded.';
});
document.getElementById('copy-json').addEventListener('click', async () => {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(jsonText());
    } else {
      const temporary = document.createElement('textarea');
      temporary.value = jsonText();
      temporary.setAttribute('readonly', '');
      temporary.style.position = 'fixed';
      temporary.style.opacity = '0';
      document.body.append(temporary);
      temporary.select();
      const copied = document.execCommand('copy');
      temporary.remove();
      if (!copied) throw new Error('Copy failed');
    }
    exportMessage.textContent = 'Questions copied as JSON.';
  } catch {
    exportMessage.textContent = 'Clipboard access is unavailable in this browser.';
  }
});
login.addEventListener('submit', async (event) => {
  event.preventDefault();
  key = password.value;
  message.textContent = 'Checking…';
  try {
    await load();
    message.textContent = '';
    inbox.hidden = false;
    loginCard.hidden = true;
    introCard.hidden = true;
    inbox.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    inbox.hidden = true;
    message.textContent = error.message;
  }
});
