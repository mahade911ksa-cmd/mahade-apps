// মাহাদে মেইল — IMAP/SMTP ইমেইল ইঞ্জিন (imapflow + nodemailer + mailparser)
// পাসওয়ার্ড: Electron safeStorage (Mac Keychain / Windows DPAPI / Linux keyring)
// দিয়ে এনক্রিপ্ট করে শুধু এই কম্পিউটারেই রাখা হয়; কোথাও পাঠানো হয় না।
// safeStorage না থাকলে AES-256-GCM + লোকাল কী ফাইল (0600) ফলব্যাক।
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { safeStorage, dialog } = require('electron');
const { ImapFlow } = require('imapflow');
const nodemailer = require('nodemailer');
const { simpleParser } = require('mailparser');

let dataDir = null;
function init(dir) { dataDir = dir; }
const accountsPath = () => path.join(dataDir, 'mail-accounts.json');

const PRESETS = {
  gmail:   { imapHost: 'imap.gmail.com', imapPort: 993, imapSecure: true,
             smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpSecure: true },
  yahoo:   { imapHost: 'imap.mail.yahoo.com', imapPort: 993, imapSecure: true,
             smtpHost: 'smtp.mail.yahoo.com', smtpPort: 465, smtpSecure: true },
  outlook: { imapHost: 'outlook.office365.com', imapPort: 993, imapSecure: true,
             smtpHost: 'smtp.office365.com', smtpPort: 587, smtpSecure: false },
  yandex:  { imapHost: 'imap.yandex.com', imapPort: 993, imapSecure: true,
             smtpHost: 'smtp.yandex.com', smtpPort: 465, smtpSecure: true },
};

// ---------- পাসওয়ার্ড এনক্রিপশন ----------
function fallbackKey() {
  const p = path.join(dataDir, '.mail-key');
  if (fs.existsSync(p)) return Buffer.from(fs.readFileSync(p, 'utf8').trim(), 'base64');
  const key = crypto.randomBytes(32);
  fs.writeFileSync(p, key.toString('base64'), { mode: 0o600 });
  return key;
}
function encryptPassword(pw) {
  if (safeStorage.isEncryptionAvailable())
    return { enc: 'safe', data: safeStorage.encryptString(pw).toString('base64') };
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', fallbackKey(), iv);
  const body = Buffer.concat([cipher.update(pw, 'utf8'), cipher.final()]);
  return { enc: 'aes', data: Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64') };
}
function decryptPassword(rec) {
  if (!rec) return '';
  if (rec.enc === 'safe')
    return safeStorage.decryptString(Buffer.from(rec.data, 'base64'));
  const buf = Buffer.from(rec.data, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', fallbackKey(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
}

// ---------- অ্যাকাউন্ট স্টোর ----------
function loadAccounts() {
  try { return JSON.parse(fs.readFileSync(accountsPath(), 'utf8')); }
  catch { return []; }
}
function saveAccounts(list) {
  const p = accountsPath();
  fs.writeFileSync(p + '.tmp', JSON.stringify(list, null, 2), { mode: 0o600 });
  fs.renameSync(p + '.tmp', p);
}
const publicAccount = a => ({
  id: a.id, name: a.name, email: a.email, preset: a.preset,
  imapHost: a.imapHost, imapPort: a.imapPort, imapSecure: a.imapSecure,
  smtpHost: a.smtpHost, smtpPort: a.smtpPort, smtpSecure: a.smtpSecure,
});
function getAccount(id) {
  const a = loadAccounts().find(x => x.id === id);
  if (!a) throw new Error('অ্যাকাউন্ট পাওয়া যায়নি / Account not found');
  return a;
}

// ---------- সংযোগ ----------
function imapClient(a) {
  return new ImapFlow({
    host: a.imapHost, port: a.imapPort, secure: a.imapSecure,
    auth: { user: a.email, pass: decryptPassword(a.password) },
    logger: false, connectionTimeout: 30000, greetingTimeout: 20000,
  });
}
function smtpTransport(a) {
  return nodemailer.createTransport({
    host: a.smtpHost, port: a.smtpPort, secure: a.smtpSecure,
    auth: { user: a.email, pass: decryptPassword(a.password) },
    connectionTimeout: 30000, greetingTimeout: 20000,
  });
}
async function withImap(a, fn) {
  const client = imapClient(a);
  await client.connect();
  try { return await fn(client); }
  finally { try { await client.logout(); } catch {} }
}
function friendlyError(e, preset) {
  const msg = String(e && e.message || e);
  if (/auth|login|credential|password|AUTHENTICATIONFAILED/i.test(msg)) {
    if (preset === 'gmail')
      return 'Gmail লগইন হয়নি। সাধারণ পাসওয়ার্ডে হবে না — 2-Step Verification চালু করে Google App Password বানিয়ে সেটা দাও। / Gmail login failed: use a Google App Password, not your normal password.';
    if (preset === 'yahoo')
      return 'Yahoo লগইন হয়নি। Yahoo-র App Password বানিয়ে সেটা দাও। / Yahoo login failed: use a Yahoo App Password.';
    return 'লগইন হয়নি — ইমেইল/পাসওয়ার্ড (বা App Password) ঠিক আছে কিনা দেখো। / Login failed, check email/password (or App Password).';
  }
  return msg;
}

// ---------- কমান্ড ----------
async function addAccount(p) {
  const preset = PRESETS[p.preset] ? p.preset : 'custom';
  const base = preset === 'custom' ? {} : PRESETS[preset];
  const a = {
    id: crypto.randomBytes(8).toString('hex'),
    name: String(p.name || p.email || '').trim(),
    email: String(p.email || '').trim(),
    preset,
    imapHost: String(p.imapHost || base.imapHost || '').trim(),
    imapPort: Number(p.imapPort || base.imapPort || 993),
    imapSecure: p.imapSecure !== undefined ? !!p.imapSecure : (base.imapSecure !== false),
    smtpHost: String(p.smtpHost || base.smtpHost || '').trim(),
    smtpPort: Number(p.smtpPort || base.smtpPort || 465),
    smtpSecure: p.smtpSecure !== undefined ? !!p.smtpSecure : (base.smtpSecure !== false),
    password: encryptPassword(String(p.password || '')),
  };
  if (!a.email || !a.imapHost || !a.smtpHost)
    throw new Error('ইমেইল ও সার্ভারের তথ্য দাও / Email and server details required');
  // যোগ করার আগে দুই সংযোগই পরীক্ষা করো — ভুল হলে সেভ হবে না
  try { await withImap(a, async () => {}); }
  catch (e) { throw new Error('IMAP: ' + friendlyError(e, preset)); }
  try { await smtpTransport(a).verify(); }
  catch (e) { throw new Error('SMTP: ' + friendlyError(e, preset)); }
  const list = loadAccounts();
  list.push(a); saveAccounts(list);
  return publicAccount(a);
}

const FOLDER_ORDER = ['INBOX', 'Sent', 'Drafts', 'Junk', 'Spam', 'Trash'];
async function listFolders(accountId) {
  const a = getAccount(accountId);
  return withImap(a, async client => {
    const boxes = await client.list();
    const out = boxes
      .filter(b => !b.flags || !b.flags.has('\\Noselect'))
      .map(b => ({
        path: b.path, name: b.name,
        specialUse: b.specialUse || null,
        delimiter: b.delimiter || '/',
      }));
    const rank = f => {
      const i = FOLDER_ORDER.findIndex(x =>
        f.path.toLowerCase() === x.toLowerCase() ||
        (f.specialUse && f.specialUse.toLowerCase() === '\\' + x.toLowerCase()));
      return i === -1 ? 99 : i;
    };
    out.sort((x, y) => rank(x) - rank(y) || x.path.localeCompare(y.path));
    return out;
  }).catch(e => { throw new Error(friendlyError(e, a.preset)); });
}

function addrText(list) {
  if (!list || !list.length) return '';
  return list.map(x => x.name ? `${x.name} <${x.address}>` : x.address).join(', ');
}
function hasAttachment(structure) {
  if (!structure) return false;
  if (structure.disposition === 'attachment') return true;
  return (structure.childNodes || []).some(hasAttachment);
}

async function listMessages(accountId, folder, limit, search) {
  const a = getAccount(accountId);
  limit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return withImap(a, async client => {
    const lock = await client.getMailboxLock(folder || 'INBOX');
    try {
      let uids;
      if (search && String(search).trim()) {
        uids = await client.search({ text: String(search).trim() }, { uid: true });
        uids = (uids || []).slice(-limit).reverse();
      } else {
        const total = client.mailbox.exists;
        if (!total) return { messages: [], total: 0 };
        const from = Math.max(1, total - limit + 1);
        uids = [];
        for await (const m of client.fetch(`${from}:*`, { uid: true }))
          uids.push(m.uid);
        uids.reverse();
      }
      if (!uids.length) return { messages: [], total: client.mailbox.exists };
      const messages = [];
      for await (const m of client.fetch(uids.join(','), {
        uid: true, envelope: true, flags: true, bodyStructure: true, internalDate: true,
      }, { uid: true })) {
        messages.push({
          uid: m.uid,
          subject: m.envelope.subject || '(বিষয় নেই / No subject)',
          from: addrText(m.envelope.from),
          to: addrText(m.envelope.to),
          date: (m.envelope.date || m.internalDate || new Date()).toISOString(),
          seen: !!(m.flags && m.flags.has('\\Seen')),
          flagged: !!(m.flags && m.flags.has('\\Flagged')),
          hasAttachment: hasAttachment(m.bodyStructure),
        });
      }
      messages.sort((x, y) => y.uid - x.uid);
      return { messages, total: client.mailbox.exists };
    } finally { lock.release(); }
  }).catch(e => { throw new Error(friendlyError(e, a.preset)); });
}

async function fetchParsed(a, folder, uid) {
  return withImap(a, async client => {
    const lock = await client.getMailboxLock(folder || 'INBOX');
    try {
      const msg = await client.fetchOne(String(uid),
        { uid: true, source: true, envelope: true }, { uid: true });
      if (!msg || !msg.source) throw new Error('মেইল পাওয়া যায়নি / Message not found');
      const parsed = await simpleParser(msg.source);
      await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }).catch(() => {});
      return parsed;
    } finally { lock.release(); }
  });
}

// HTML থেকে দেখার মতো লেখা বের করো (plain text part না থাকলে fallback)
function htmlToText(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}
// embedded (cid:) ছবি data URI করে HTML-এ বসাও, যাতে খুললেই দেখা যায়
function embedCidImages(html, attachments) {
  let out = String(html || '');
  for (const att of attachments || []) {
    const cid = String(att.cid || att.contentId || '').replace(/^<|>$/g, '');
    if (!cid || !att.content) continue;
    const uri = `data:${att.contentType || 'application/octet-stream'};base64,` +
      att.content.toString('base64');
    for (const variant of [cid, encodeURIComponent(cid)]) {
      out = out.split('cid:' + variant).join(uri);
    }
  }
  return out;
}

async function getMessage(accountId, folder, uid) {
  const a = getAccount(accountId);
  const parsed = await fetchParsed(a, folder, uid)
    .catch(e => { throw new Error(friendlyError(e, a.preset)); });
  const html = parsed.html ? embedCidImages(parsed.html, parsed.attachments) : '';
  const text = (parsed.text && parsed.text.trim()) ? parsed.text
    : (html ? htmlToText(html) : '');
  return {
    subject: parsed.subject || '(বিষয় নেই / No subject)',
    from: parsed.from ? parsed.from.text : '',
    to: parsed.to ? parsed.to.text : '',
    cc: parsed.cc ? parsed.cc.text : '',
    date: parsed.date ? parsed.date.toISOString() : '',
    html,
    text,
    attachments: (parsed.attachments || []).map((att, i) => ({
      index: i, filename: att.filename || `attachment-${i + 1}`,
      size: att.size || (att.content ? att.content.length : 0),
      contentType: att.contentType || '',
    })),
  };
}

async function downloadAttachment(win, accountId, folder, uid, index) {
  const a = getAccount(accountId);
  const parsed = await fetchParsed(a, folder, uid);
  const att = (parsed.attachments || [])[Number(index)];
  if (!att) throw new Error('অ্যাটাচমেন্ট পাওয়া যায়নি / Attachment not found');
  const r = await dialog.showSaveDialog(win, {
    defaultPath: att.filename || 'attachment',
  });
  if (r.canceled || !r.filePath) return { saved: false };
  fs.writeFileSync(r.filePath, att.content);
  return { saved: true, path: r.filePath };
}

async function sendMail(accountId, p) {
  const a = getAccount(accountId);
  const attachments = (Array.isArray(p.attachments) ? p.attachments : [])
    .filter(x => x && x.path && fs.existsSync(x.path))
    .map(x => ({ filename: path.basename(x.path), path: x.path }));
  try {
    const info = await smtpTransport(a).sendMail({
      from: a.name ? `${a.name} <${a.email}>` : a.email,
      to: String(p.to || ''), cc: String(p.cc || '') || undefined,
      subject: String(p.subject || ''),
      text: String(p.text || ''),
      html: p.html ? String(p.html) : undefined,
      attachments,
    });
    return { messageId: info.messageId };
  } catch (e) { throw new Error(friendlyError(e, a.preset)); }
}

async function setSeen(accountId, folder, uid, seen) {
  const a = getAccount(accountId);
  return withImap(a, async client => {
    const lock = await client.getMailboxLock(folder || 'INBOX');
    try {
      if (seen) await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
      else await client.messageFlagsRemove(String(uid), ['\\Seen'], { uid: true });
      return true;
    } finally { lock.release(); }
  });
}

async function deleteMessage(accountId, folder, uid) {
  const a = getAccount(accountId);
  return withImap(a, async client => {
    const boxes = await client.list();
    const trash = boxes.find(b => b.specialUse === '\\Trash') ||
      boxes.find(b => /trash|deleted/i.test(b.path));
    const lock = await client.getMailboxLock(folder || 'INBOX');
    try {
      if (trash && trash.path !== folder)
        await client.messageMove(String(uid), trash.path, { uid: true });
      else
        await client.messageDelete(String(uid), { uid: true });
      return true;
    } finally { lock.release(); }
  });
}

// একসাথে অনেক মেইল ডিলিট: Trash-এ পাঠায়; Trash ফোল্ডারের ভেতরে হলে স্থায়ী মুছে।
async function deleteMessages(accountId, folder, uids) {
  const list = (Array.isArray(uids) ? uids : [])
    .map(u => String(u)).filter(u => /^\d+$/.test(u));
  if (!list.length) return { deleted: 0 };
  const a = getAccount(accountId);
  return withImap(a, async client => {
    const boxes = await client.list();
    const trash = boxes.find(b => b.specialUse === '\\Trash') ||
      boxes.find(b => /trash|deleted/i.test(b.path));
    const lock = await client.getMailboxLock(folder || 'INBOX');
    try {
      const seq = list.join(',');
      if (trash && trash.path !== folder)
        await client.messageMove(seq, trash.path, { uid: true });
      else
        await client.messageDelete(seq, { uid: true });
      return { deleted: list.length };
    } finally { lock.release(); }
  });
}

async function handleMailCommand(win, cmd, p) {
  p = p && typeof p === 'object' ? p : {};
  switch (cmd) {
    case 'mailListAccounts': return loadAccounts().map(publicAccount);
    case 'mailAddAccount': return addAccount(p);
    case 'mailRemoveAccount': {
      saveAccounts(loadAccounts().filter(x => x.id !== p.accountId));
      return true;
    }
    case 'mailListFolders': return listFolders(p.accountId);
    case 'mailListMessages': return listMessages(p.accountId, p.folder, p.limit, p.search);
    case 'mailGetMessage': return getMessage(p.accountId, p.folder, p.uid);
    case 'mailDownloadAttachment':
      return downloadAttachment(win, p.accountId, p.folder, p.uid, p.index);
    case 'mailSend': return sendMail(p.accountId, p);
    case 'mailSetSeen': return setSeen(p.accountId, p.folder, p.uid, !!p.seen);
    case 'mailDelete': return deleteMessage(p.accountId, p.folder, p.uid);
    case 'mailDeleteMany': return deleteMessages(p.accountId, p.folder, p.uids);
    case 'mailPickFiles': {
      const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] });
      return (r.canceled ? [] : r.filePaths).map(f => ({ path: f, name: path.basename(f) }));
    }
    default: return undefined;
  }
}

module.exports = { init, handleMailCommand, PRESETS };
