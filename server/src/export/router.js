// POST /api/export          {format, fileName, doc}                 -> the file (download)
// POST /api/export/email    {format, fileName, doc, to, cc, subject, message} -> {sent, to}
// GET  /api/export/config   -> {email: true|false, allowed: [domains]}  (is SMTP set up?)
// SMTP settings come from server/.env (SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM,
// MAIL_ALLOWED_DOMAINS, MAIL_MAX_RECIPIENTS). Nothing is sent unless SMTP_HOST is set.
import { Router } from 'express';
import nodemailer from 'nodemailer';
import { build, cleanDoc, FORMATS } from './build.js';

const env = process.env;
const allowed = String(env.MAIL_ALLOWED_DOMAINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const maxTo = Math.max(1, Number(env.MAIL_MAX_RECIPIENTS) || 20);
let transport = null;
const mailer = () => {
  if (!env.SMTP_HOST) return null;
  transport ||= nodemailer.createTransport({
    host: env.SMTP_HOST, port: Number(env.SMTP_PORT) || 587, secure: /^(1|true|yes)$/i.test(env.SMTP_SECURE || '') || Number(env.SMTP_PORT) === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS || '' } : undefined,
    tls: /^(0|false|no)$/i.test(env.SMTP_TLS_VERIFY || '') ? { rejectUnauthorized: false } : undefined,
  });
  return transport;
};

const EMAIL = /^[^\s@<>(),;:"]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
function recipients(v) {
  const list = (Array.isArray(v) ? v : String(v || '').split(/[,;\s]+/)).map((s) => String(s).trim()).filter(Boolean);
  const bad = list.filter((a) => !EMAIL.test(a));
  if (bad.length) throw Object.assign(new Error(`Not an email address: ${bad.slice(0, 3).join(', ')}`), { status: 400 });
  const off = allowed.length ? list.filter((a) => !allowed.includes(a.split('@')[1].toLowerCase())) : [];
  if (off.length) throw Object.assign(new Error(`Mail may only go to ${allowed.map((d) => '@' + d).join(', ')} (MAIL_ALLOWED_DOMAINS): ${off.slice(0, 3).join(', ')}`), { status: 400 });
  return list;
}
const fileName = (n, fmt) => (String(n || 'report').replace(/[^\w .-]+/g, ' ').trim().slice(0, 80) || 'report') + '.' + fmt;

export function exportRouter() {
  const r = Router();
  r.get('/config', (req, res) => res.json({ email: !!env.SMTP_HOST, allowed, maxRecipients: maxTo, formats: Object.keys(FORMATS) }));

  r.post('/', async (req, res, next) => {
    try {
      const fmt = String(req.body?.format || '');
      if (!FORMATS[fmt]) return res.status(400).json({ error: 'Format must be csv, xlsx, pdf or html' });
      const buf = await build(fmt, cleanDoc(req.body.doc));
      const name = fileName(req.body.fileName || req.body.doc?.title, fmt);
      res.setHeader('Content-Type', FORMATS[fmt]);
      res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
      res.send(buf);
    } catch (e) { next(e); }
  });

  r.post('/email', async (req, res, next) => {
    try {
      const t = mailer();
      if (!t) return res.status(501).json({ error: 'Email is not set up on the server: add SMTP_HOST (and SMTP_USER, SMTP_PASS, MAIL_FROM) to server/.env and restart.' });
      const b = req.body || {};
      const fmt = String(b.format || 'pdf');
      if (!FORMATS[fmt]) return res.status(400).json({ error: 'Format must be csv, xlsx, pdf or html' });
      const to = recipients(b.to), cc = recipients(b.cc);
      if (!to.length) return res.status(400).json({ error: 'Give at least one email address' });
      if (to.length + cc.length > maxTo) return res.status(400).json({ error: `At most ${maxTo} recipients (MAIL_MAX_RECIPIENTS)` });
      const doc = cleanDoc(b.doc);
      const buf = await build(fmt, doc);
      const who = req.session?.user?.login || req.session?.user?.name || '';
      const subject = String(b.subject || doc.title).replace(/[\r\n]+/g, ' ').slice(0, 200);
      const message = String(b.message || '').slice(0, 5000);
      const info = await t.sendMail({
        from: env.MAIL_FROM || env.SMTP_USER, to, cc: cc.length ? cc : undefined, subject,
        text: `${message ? message + '\n\n' : ''}${doc.title}${doc.subtitle ? '\n' + doc.subtitle : ''}\n\nAttached: ${fileName(b.fileName || doc.title, fmt)}${who ? `\nSent from the reports app by ${who}.` : ''}`,
        attachments: [{ filename: fileName(b.fileName || doc.title, fmt), content: buf, contentType: FORMATS[fmt] }],
      });
      console.log(`[export] mailed ${fmt} "${doc.title}" to ${to.length + cc.length} recipient(s)${who ? ' for ' + who : ''} (${info.messageId || 'ok'})`);
      res.json({ sent: true, to, cc });
    } catch (e) { next(e); }
  });
  return r;
}
