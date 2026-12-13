'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const { PrismaClient, QuestionStatus } = require('@prisma/client');

const app = express();
const prisma = new PrismaClient();
const root = __dirname;
const labels = { delivered: QuestionStatus.DELIVERED, seen: QuestionStatus.SEEN, answered: QuestionStatus.ANSWERED, rejected: QuestionStatus.REJECTED };
const cookieName = 'ask_admin';

app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.use('/assets', express.static(path.join(root, 'assets'), { maxAge: '1d', etag: true }));
app.get('/ask', (_req, res) => res.sendFile(path.join(root, 'ask.html')));
app.get('/admin', (_req, res) => res.sendFile(path.join(root, 'admin.html')));
app.get('/', (_req, res) => res.sendFile(path.join(root, 'index.html')));
app.get('/404.html', (_req, res) => res.status(404).sendFile(path.join(root, '404.html')));

function isValidAdminPassword(input) {
  const configured = process.env.ADMIN_PASSWORD;
  if (typeof input !== 'string' || !configured) return false;
  const supplied = Buffer.from(input, 'utf8');
  const expected = Buffer.from(configured, 'utf8');
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}
function signSession(expires) {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret) throw new Error('ADMIN_SESSION_SECRET is not configured');
  const value = String(expires);
  const signature = crypto.createHmac('sha256', secret).update(value).digest('base64url');
  return `${value}.${signature}`;
}
function validSession(value) {
  if (typeof value !== 'string') return false;
  const [expiresText, signature, extra] = value.split('.');
  if (!expiresText || !signature || extra !== undefined || !/^\d+$/.test(expiresText)) return false;
  const expires = Number(expiresText);
  if (expires < Date.now() || expires > Date.now() + 2 * 60 * 60 * 1000 + 1000) return false;
  const expected = crypto.createHmac('sha256', process.env.ADMIN_SESSION_SECRET || '').update(expiresText).digest();
  let actual;
  try { actual = Buffer.from(signature, 'base64url'); } catch { return false; }
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
function setAdminCookie(res) {
  const maxAge = 2 * 60 * 60;
  res.setHeader('Set-Cookie', `${cookieName}=${signSession(Date.now() + maxAge * 1000)}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Strict`);
}
function getCookie(req, name) {
  const match = (req.headers.cookie || '').split(';').map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : '';
}
function publicQuestion(row) {
  return { id: row.id, name: row.name || 'Anonymous', question: row.question, status: row.status.toLowerCase(), createdAt: row.createdAt.toISOString() };
}

app.get('/api/questions', async (req, res, next) => {
  try {
    if (req.query.admin === '1') {
      if (!process.env.ADMIN_PASSWORD) return res.status(503).json({ error: 'Admin access is not configured. Set ADMIN_PASSWORD in Plesk and restart the Node app.' });
      if (!isValidAdminPassword(req.get('X-Admin-Password'))) return res.status(401).json({ error: 'Incorrect admin password. Check ADMIN_PASSWORD in Plesk.' });
      setAdminCookie(res);
      const questions = await prisma.question.findMany({ orderBy: { createdAt: 'desc' } });
      return res.json({ questions: questions.map(publicQuestion) });
    }
    const questions = await prisma.question.findMany({ orderBy: { createdAt: 'desc' } });
    return res.json({ questions: questions.map(publicQuestion) });
  } catch (error) { next(error); }
});
app.post('/api/questions', async (req, res, next) => {
  try {
    const { action } = req.body || {};
    if (action === 'submit') {
      const question = typeof req.body.question === 'string' ? req.body.question.trim() : '';
      const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
      if ([...question].length < 4 || [...question].length > 1200) return res.status(422).json({ error: 'Questions must be 4–1,200 characters.' });
      if ([...name].length > 60) return res.status(422).json({ error: 'Name must be 60 characters or fewer.' });
      const created = await prisma.question.create({ data: { question, name: name || null } });
      return res.status(201).json({ ok: true, question: publicQuestion(created) });
    }
    if (action === 'status') {
      if (!validSession(getCookie(req, cookieName))) return res.status(401).json({ error: 'Your admin session expired. Sign in again.' });
      const status = typeof req.body.status === 'string' ? labels[req.body.status.toLowerCase()] : undefined;
      if (!status) return res.status(422).json({ error: 'Unknown status.' });
      try {
        const updated = await prisma.question.update({ where: { id: String(req.body.id || '') }, data: { status } });
        return res.json({ ok: true, question: publicQuestion(updated) });
      } catch (error) {
        if (error.code === 'P2025') return res.status(404).json({ error: 'Question not found.' });
        throw error;
      }
    }
    if (action === 'delete') {
      if (!validSession(getCookie(req, cookieName))) return res.status(401).json({ error: 'Your admin session expired. Sign in again.' });
      try {
        await prisma.question.delete({ where: { id: String(req.body.id || '') } });
        return res.json({ ok: true });
      } catch (error) {
        if (error.code === 'P2025') return res.status(404).json({ error: 'Question not found.' });
        throw error;
      }
    }
    return res.status(400).json({ error: 'Unknown action.' });
  } catch (error) { next(error); }
});

app.use((req, res) => res.status(404).sendFile(path.join(root, '404.html')));
app.use((error, _req, res, _next) => {
  console.error(error);
  if (!_req.path.startsWith('/api/')) {
    return res.status(500).type('text').send('The portfolio page could not be loaded. Check that index.html, ask.html, admin.html, and assets/ are in the configured Plesk application root.');
  }
  const code = error && error.code;
  if (!process.env.DATABASE_URL) {
    return res.status(503).json({ error: 'The inbox database is not configured. Set DATABASE_URL in Plesk, then run npx prisma migrate deploy.' });
  }
  if (code === 'P1000' || code === 'P1010') {
    return res.status(503).json({ error: 'MariaDB rejected the connection. Check the Plesk database username, password, and permissions.' });
  }
  if (code === 'P1001' || code === 'P1002' || code === 'P1017') {
    return res.status(503).json({ error: 'The app cannot reach MariaDB. Check the database host and that MariaDB is running in Plesk.' });
  }
  if (code === 'P2021' || code === 'P2022') {
    return res.status(503).json({ error: 'The inbox table is missing or outdated. Run npx prisma migrate deploy from the application root.' });
  }
  return res.status(503).json({ error: 'The inbox service is not ready. Check the Plesk Node.js error log for the underlying database error.' });
});

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, '0.0.0.0', () => console.log(`Portfolio app listening on ${port}`));
async function shutdown() { server.close(); await prisma.$disconnect(); process.exit(0); }
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
