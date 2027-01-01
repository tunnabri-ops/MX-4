'use strict';

const crypto = require('node:crypto');

const MEDIA_PATTERNS = [
  /<media omitted>/i,
  /\b(image|video|audio|voice message|sticker|document|photo|gif) omitted\b/i,
  /^\[(photo|video|voice|audio|sticker|file|document|gif|location|contact)\]$/i,
  /^\(file attached\)$/i,
];
const LINK_RE = /https?:\/\/[^\s<>"')\]]+/gi;

function extractLinks(text) {
  return [...String(text || '').matchAll(LINK_RE)].map((m) => m[0].replace(/[.,;!?]+$/, ''));
}

function classify(text) {
  const t = String(text || '').trim();
  if (MEDIA_PATTERNS.some((re) => re.test(t))) return 'media';
  if (extractLinks(t).length && t.replace(LINK_RE, '').trim().length < 12) return 'link';
  return 'text';
}

function messageId(chat, sender, timestamp, text) {
  return crypto.createHash('sha256')
    .update([chat, sender, timestamp || '', text].join('\u0000'))
    .digest('hex').slice(0, 16);
}

function makeMessage({ chat = 'Unknown chat', sender = 'Unknown', timestamp = null, text = '', kind = null }) {
  const cleanText = String(text ?? '').replace(/\r\n/g, '\n').trim();
  const ts = timestamp && !Number.isNaN(Date.parse(timestamp)) ? new Date(timestamp).toISOString() : null;
  return {
    id: messageId(chat, sender, ts, cleanText),
    chat: String(chat || 'Unknown chat'),
    sender: String(sender || 'Unknown'),
    timestamp: ts,
    text: cleanText,
    kind: kind || classify(cleanText),
    links: extractLinks(cleanText),
  };
}

/* ---------------- WhatsApp .txt export ---------------- */

// Android: 12/30/26, 9:05 AM - Name: text   |  30/12/2026, 09:05 - Name: text
// iOS:     [30/12/2026, 09:05:12] Name: text
const WA_ANDROID = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?\s+-\s+(.*)$/;
const WA_IOS = /^\[(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?\]\s+(.*)$/;

function waTimestamp(a, b, year, hour, minute, second, ampm, dayFirst) {
  let day = Number(a);
  let month = Number(b);
  if (!dayFirst && Number(a) <= 12 && Number(b) > 12) { day = Number(b); month = Number(a); }
  if (dayFirst && Number(b) <= 12 && Number(a) > 12) { /* already day/month */ }
  if (!dayFirst && Number(a) <= 12 && Number(b) <= 12) { month = Number(a); day = Number(b); }
  let y = Number(year);
  if (y < 100) y += 2000;
  let h = Number(hour);
  if (ampm) {
    const pm = /pm/i.test(ampm);
    if (pm && h < 12) h += 12;
    if (!pm && h === 12) h = 0;
  }
  const d = new Date(Date.UTC(y, month - 1, day, h, Number(minute), Number(second || 0)));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function parseWhatsApp(content, chatName = 'WhatsApp chat') {
  const lines = String(content).replace(/^\uFEFF/, '').split(/\r?\n/);
  // Decide date order from any unambiguous line: a first field > 12 means day-first.
  let dayFirst = false;
  for (const line of lines) {
    const m = line.match(WA_ANDROID) || line.match(WA_IOS);
    if (m && Number(m[1]) > 12) { dayFirst = true; break; }
    if (m && Number(m[2]) > 12) { dayFirst = false; break; }
  }
  const messages = [];
  let current = null;
  for (const rawLine of lines) {
    const line = rawLine.replace(/[\u200e\u200f]/g, '');
    const m = line.match(WA_ANDROID) || line.match(WA_IOS);
    if (m) {
      const rest = m[8];
      const sep = rest.indexOf(': ');
      const timestamp = waTimestamp(m[1], m[2], m[3], m[4], m[5], m[6], m[7], dayFirst);
      if (sep > 0 && sep < 80) {
        current = makeMessage({ chat: chatName, sender: rest.slice(0, sep), timestamp, text: rest.slice(sep + 2) });
      } else {
        current = makeMessage({ chat: chatName, sender: 'System', timestamp, text: rest, kind: 'system' });
      }
      messages.push(current);
    } else if (current && line.trim()) {
      current.text = `${current.text}\n${line}`.trim();
      current.links = extractLinks(current.text);
      current.kind = current.kind === 'system' ? 'system' : classify(current.text);
      current.id = messageId(current.chat, current.sender, current.timestamp, current.text);
    }
  }
  return messages;
}

/* ---------------- Telegram result.json export ---------------- */

function telegramText(text) {
  if (typeof text === 'string') return text;
  if (Array.isArray(text)) {
    return text.map((part) => (typeof part === 'string' ? part : (part && part.text) || '')).join('');
  }
  return '';
}

function parseTelegram(content) {
  const data = typeof content === 'string' ? JSON.parse(content) : content;
  const chats = [];
  if (Array.isArray(data.messages)) chats.push({ name: data.name || 'Telegram chat', messages: data.messages });
  if (data.chats && Array.isArray(data.chats.list)) {
    for (const c of data.chats.list) chats.push({ name: c.name || 'Telegram chat', messages: c.messages || [] });
  }
  const out = [];
  for (const chat of chats) {
    for (const msg of chat.messages) {
      if (!msg || typeof msg !== 'object') continue;
      const text = telegramText(msg.text);
      if (msg.type === 'service') {
        out.push(makeMessage({
          chat: chat.name, sender: 'System', timestamp: msg.date,
          text: text || msg.action || 'service event', kind: 'system',
        }));
        continue;
      }
      const mediaKind = msg.photo || msg.file || msg.media_type ? 'media' : null;
      out.push(makeMessage({
        chat: chat.name,
        sender: msg.from || 'Unknown',
        timestamp: msg.date,
        text: text || (mediaKind ? `[${msg.media_type || 'file'}]` : ''),
        kind: mediaKind && !text ? 'media' : undefined,
      }));
    }
  }
  return out;
}

/* ---------------- Generic JSON / JSONL / CSV ---------------- */

function fromRecord(rec, fallbackChat) {
  if (!rec || typeof rec !== 'object') return null;
  const text = rec.text ?? rec.message ?? rec.body ?? rec.content ?? '';
  const sender = rec.sender ?? rec.from ?? rec.author ?? rec.name ?? 'Unknown';
  const timestamp = rec.timestamp ?? rec.date ?? rec.time ?? rec.created_at ?? null;
  const chat = rec.chat ?? rec.conversation ?? rec.channel ?? fallbackChat;
  if (!String(text).trim() && !rec.kind) return null;
  return makeMessage({ chat, sender, timestamp, text, kind: rec.kind || undefined });
}

function parseJsonLines(content, chatName = 'Imported chat') {
  const out = [];
  String(content).split(/\r?\n/).forEach((l, i) => {
    if (!l.trim()) return;
    let rec;
    try { rec = JSON.parse(l); } catch { throw new Error(`JSONL line ${i + 1}: invalid JSON`); }
    const msg = fromRecord(rec, chatName);
    if (msg) out.push(msg);
  });
  return out;
}

function parseJsonArray(content, chatName = 'Imported chat') {
  const data = typeof content === 'string' ? JSON.parse(content) : content;
  const rows = Array.isArray(data) ? data : (data.messages || []);
  return rows.map((r) => fromRecord(r, chatName)).filter(Boolean);
}

// Rows are parsed over the whole content, not line by line, so a quoted
// field may contain newlines (mx4's own CSV export produces those whenever
// a message spans lines).
function parseCsvRows(content) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const text = String(content).replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

function parseCsv(content, chatName = 'Imported chat') {
  const rows = parseCsvRows(content);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = (names) => header.findIndex((h) => names.includes(h));
  const iTs = idx(['timestamp', 'date', 'time', 'created_at']);
  const iSender = idx(['sender', 'from', 'author', 'name']);
  const iText = idx(['text', 'message', 'body', 'content']);
  const iChat = idx(['chat', 'conversation', 'channel']);
  if (iText === -1) throw new Error('CSV needs a text/message column');
  return rows.slice(1).map((cells) => fromRecord({
    timestamp: iTs >= 0 ? cells[iTs] : null,
    sender: iSender >= 0 ? cells[iSender] : 'Unknown',
    text: cells[iText] || '',
    chat: iChat >= 0 ? cells[iChat] : chatName,
  }, chatName)).filter(Boolean);
}

/* ---------------- Format detection + archive ---------------- */

function detectFormat(filename = '', content = '') {
  const name = String(filename).toLowerCase();
  const head = String(content).trimStart().slice(0, 4000);
  if (name.endsWith('.jsonl') || name.endsWith('.ndjson')) return 'jsonl';
  if (name.endsWith('.csv')) return 'csv';
  if (head.startsWith('{') || head.startsWith('[')) {
    try {
      const data = JSON.parse(content);
      if (data && (Array.isArray(data.messages) || (data.chats && Array.isArray(data.chats.list)))) return 'telegram';
      if (data && data.format === 'mx4-archive') return 'archive';
      return 'json';
    } catch { return 'json'; }
  }
  if (/^timestamp|^date|^sender|^from/i.test(head) && head.split('\n')[0].includes(',')) return 'csv';
  return 'whatsapp';
}

function parseExport(filename, content, chatName) {
  const format = detectFormat(filename, content);
  const fallback = chatName || String(filename || 'Imported chat').replace(/\.[^.]+$/, '') || 'Imported chat';
  let messages;
  if (format === 'telegram') messages = parseTelegram(content);
  else if (format === 'jsonl') messages = parseJsonLines(content, fallback);
  else if (format === 'json') messages = parseJsonArray(content, fallback);
  else if (format === 'csv') messages = parseCsv(content, fallback);
  else if (format === 'archive') messages = JSON.parse(content).messages.map((r) => fromRecord(r, fallback)).filter(Boolean);
  else messages = parseWhatsApp(content, fallback);
  return { format, messages };
}

function createArchive(messages = []) {
  const byId = new Map();
  for (const m of messages) if (!byId.has(m.id)) byId.set(m.id, m);
  const sorted = [...byId.values()].sort((a, b) => String(a.timestamp || '').localeCompare(String(b.timestamp || '')));
  return { format: 'mx4-archive', version: 1, exportedAt: new Date().toISOString(), messages: sorted };
}

function mergeArchives(archive, messages) {
  const before = archive.messages.length;
  const merged = createArchive([...archive.messages, ...messages]);
  return { archive: merged, added: merged.messages.length - before, duplicates: messages.length - (merged.messages.length - before) };
}

/* ---------------- Search, stats, export ---------------- */

function searchMessages(messages, query = '', filters = {}) {
  const terms = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  const after = filters.after ? Date.parse(filters.after) : null;
  const before = filters.before ? Date.parse(filters.before) : null;
  const results = [];
  for (const m of messages) {
    if (filters.sender && m.sender.toLowerCase() !== String(filters.sender).toLowerCase()) continue;
    if (filters.chat && m.chat.toLowerCase() !== String(filters.chat).toLowerCase()) continue;
    if (filters.kind && m.kind !== filters.kind) continue;
    if (filters.hasLink && !m.links.length) continue;
    const t = m.timestamp ? Date.parse(m.timestamp) : null;
    if (after !== null && (t === null || t < after)) continue;
    if (before !== null && (t === null || t > before)) continue;
    const hay = `${m.sender} ${m.chat} ${m.text}`.toLowerCase();
    if (!terms.every((term) => hay.includes(term))) continue;
    let score = 0;
    for (const term of terms) score += hay.split(term).length - 1;
    results.push({ ...m, score });
  }
  results.sort((a, b) => b.score - a.score || String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
  return results.slice(0, filters.limit || 100);
}

function countBy(messages, key) {
  const counts = new Map();
  for (const m of messages) counts.set(m[key], (counts.get(m[key]) || 0) + 1);
  return [...counts.entries()].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function computeStats(messages) {
  const dated = messages.filter((m) => m.timestamp);
  const byDay = new Map();
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  for (const m of dated) {
    const day = m.timestamp.slice(0, 10);
    byDay.set(day, (byDay.get(day) || 0) + 1);
    byHour[Number(m.timestamp.slice(11, 13))].count += 1;
  }
  const days = [...byDay.entries()].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));
  const replyGaps = [];
  for (let i = 1; i < dated.length; i += 1) {
    if (dated[i].chat !== dated[i - 1].chat || dated[i].sender === dated[i - 1].sender) continue;
    if (dated[i].sender === 'System' || dated[i - 1].sender === 'System') continue;
    const gap = (Date.parse(dated[i].timestamp) - Date.parse(dated[i - 1].timestamp)) / 1000;
    if (gap >= 0 && gap <= 6 * 3600) replyGaps.push(gap);
  }
  const totalChars = messages.reduce((sum, m) => sum + m.text.length, 0);
  return {
    totalMessages: messages.length,
    chats: countBy(messages, 'chat'),
    senders: countBy(messages.filter((m) => m.sender !== 'System'), 'sender'),
    kinds: countBy(messages, 'kind'),
    links: messages.reduce((sum, m) => sum + m.links.length, 0),
    media: messages.filter((m) => m.kind === 'media').length,
    firstAt: dated.length ? dated[0].timestamp : null,
    lastAt: dated.length ? dated[dated.length - 1].timestamp : null,
    activeDays: days.length,
    busiestDay: days.length ? [...days].sort((a, b) => b.count - a.count)[0] : null,
    byDay: days,
    byHour,
    averageMessageLength: messages.length ? Math.round(totalChars / messages.length) : 0,
    medianReplySeconds: median(replyGaps),
  };
}

function redactText(text) {
  return String(text)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/https?:\/\/[^\s]+/g, '[link]')
    .replace(/\+?\d[\d\s-]{7,}\d/g, '[number]');
}

function redactMessages(messages) {
  const aliases = new Map();
  const chatAliases = new Map();
  let participants = 0;
  let chats = 0;
  for (const m of messages) {
    if (!aliases.has(m.sender)) {
      aliases.set(m.sender, m.sender === 'System' ? 'System' : `Participant ${++participants}`);
    }
    if (!chatAliases.has(m.chat)) chatAliases.set(m.chat, `Chat ${++chats}`);
  }
  // Names mentioned inside message text leak just as surely as the sender
  // column, and a chat title often is a person's name, so both are aliased.
  const names = [...aliases.entries()]
    .filter(([name]) => name !== 'System' && name.length > 1)
    .sort((a, b) => b[0].length - a[0].length);
  const escapeRe = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return messages.map((m) => {
    let text = redactText(m.text);
    for (const [name, alias] of names) {
      text = text.replace(new RegExp(`\\b${escapeRe(name)}\\b`, 'g'), alias);
    }
    return { ...m, chat: chatAliases.get(m.chat), sender: aliases.get(m.sender), text, links: [] };
  });
}

function toMarkdown(messages, title = 'Chat archive') {
  const lines = [`# ${title}`, ''];
  let lastChat = null;
  let lastDay = null;
  for (const m of messages) {
    if (m.chat !== lastChat) { lines.push(`## ${m.chat}`, ''); lastChat = m.chat; lastDay = null; }
    const day = m.timestamp ? m.timestamp.slice(0, 10) : 'Undated';
    if (day !== lastDay) { lines.push(`### ${day}`, ''); lastDay = day; }
    const time = m.timestamp ? m.timestamp.slice(11, 16) : '--:--';
    lines.push(`- **${time} ${m.sender}:** ${m.text.replace(/\n/g, ' ')}`);
  }
  return `${lines.join('\n')}\n`;
}

function csvCell(value) {
  const s = String(value ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(messages) {
  const rows = [['timestamp', 'chat', 'sender', 'kind', 'text']];
  for (const m of messages) rows.push([m.timestamp || '', m.chat, m.sender, m.kind, m.text]);
  return `${rows.map((r) => r.map(csvCell).join(',')).join('\n')}\n`;
}

module.exports = {
  extractLinks, classify, parseWhatsApp, parseTelegram, parseJsonLines, parseJsonArray,
  parseCsv, parseCsvRows, detectFormat, parseExport, createArchive, mergeArchives,
  searchMessages, computeStats, redactText, redactMessages, toMarkdown, toCsv,
};
