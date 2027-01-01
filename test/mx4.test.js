'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../src/core');
const { handleMessage } = require('../src/mcp');
const { createServer } = require('../src/server');

const WA = fs.readFileSync(path.join(__dirname, '..', 'examples', 'whatsapp.txt'), 'utf8');
const TG = fs.readFileSync(path.join(__dirname, '..', 'examples', 'telegram.json'), 'utf8');

test('parses WhatsApp Android export with system line and multiline message', () => {
  const messages = core.parseWhatsApp(WA, 'Maya & Arif');
  assert.equal(messages.length, 7);
  assert.equal(messages[0].kind, 'system');
  assert.equal(messages[1].sender, 'Maya');
  assert.match(messages[3].text, /spare cables/);
  assert.equal(messages[1].timestamp, '2026-12-28T09:03:00.000Z');
});

test('parses WhatsApp iOS export, day-first dates', () => {
  const messages = core.parseWhatsApp('[30/12/2026, 21:05:12] Ana: See you\n[31/12/2026, 08:00:00] Ben: OK', 'Chat');
  assert.equal(messages.length, 2);
  assert.equal(messages[0].timestamp, '2026-12-30T21:05:12.000Z');
  assert.equal(messages[1].sender, 'Ben');
});

test('extracts links and classifies media placeholders', () => {
  const messages = core.parseWhatsApp(WA, 'Chat');
  const invoice = messages.find((m) => m.text.includes('invoice'));
  assert.deepEqual(invoice.links, ['https://example.com/invoice/42']);
  assert.equal(messages.find((m) => m.text.includes('Media omitted')).kind, 'media');
});

test('parses Telegram result.json including entity text and photo', () => {
  const messages = core.parseTelegram(TG);
  assert.equal(messages.length, 4);
  assert.equal(messages[0].kind, 'system');
  assert.equal(messages[2].text, 'Meet at the north gate, 7 AM sharp');
  assert.equal(messages[3].kind, 'media');
  assert.equal(messages[1].chat, 'Weekend Hikers');
});

test('parses Telegram full-account export shape', () => {
  const data = { chats: { list: [{ name: 'A', messages: [{ type: 'message', date: '2026-01-01T10:00:00', from: 'Ana', text: 'hi' }] }] } };
  const messages = core.parseTelegram(JSON.stringify(data));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].chat, 'A');
});

test('parses generic JSONL and JSON array records', () => {
  const jsonl = '{"sender":"Ana","timestamp":"2026-01-01T10:00:00Z","text":"hello"}\n{"from":"Ben","date":"2026-01-01T10:01:00Z","message":"hi"}';
  assert.equal(core.parseJsonLines(jsonl, 'C').length, 2);
  assert.equal(core.parseJsonArray('[{"author":"Ana","body":"hey"}]', 'C')[0].sender, 'Ana');
});

test('parses CSV with quoted commas', () => {
  const csv = 'timestamp,sender,text\n2026-01-01T10:00:00Z,Ana,"hello, world"\n2026-01-01T10:01:00Z,Ben,"she said ""hi"""';
  const messages = core.parseCsv(csv, 'C');
  assert.equal(messages[0].text, 'hello, world');
  assert.equal(messages[1].text, 'she said "hi"');
});

test('detects export formats', () => {
  assert.equal(core.detectFormat('chat.txt', WA), 'whatsapp');
  assert.equal(core.detectFormat('result.json', TG), 'telegram');
  assert.equal(core.detectFormat('x.jsonl', '{}'), 'jsonl');
  assert.equal(core.detectFormat('x.csv', 'a,b'), 'csv');
});

test('archive dedupes identical messages and merge reports counts', () => {
  const messages = core.parseWhatsApp(WA, 'Chat');
  const archive = core.createArchive([...messages, ...messages]);
  assert.equal(archive.messages.length, messages.length);
  const merged = core.mergeArchives(archive, messages);
  assert.equal(merged.added, 0);
  assert.equal(merged.duplicates, messages.length);
});

test('search requires all terms and honours sender and link filters', () => {
  const messages = core.parseWhatsApp(WA, 'Chat');
  assert.equal(core.searchMessages(messages, 'venue booking').length, 1);
  assert.equal(core.searchMessages(messages, 'venue missing').length, 0);
  assert.equal(core.searchMessages(messages, '', { hasLink: true }).length, 1);
  assert.ok(core.searchMessages(messages, '', { sender: 'maya' }).every((m) => m.sender === 'Maya'));
});

test('search honours date range filters', () => {
  const messages = core.parseWhatsApp(WA, 'Chat');
  const results = core.searchMessages(messages, '', { after: '2026-12-29', before: '2026-12-30' });
  assert.equal(results.length, 2);
});

test('stats count senders, links, days and reply gaps', () => {
  const stats = core.computeStats(core.parseWhatsApp(WA, 'Chat'));
  assert.equal(stats.totalMessages, 7);
  assert.equal(stats.links, 1);
  assert.equal(stats.media, 1);
  assert.equal(stats.activeDays, 2);
  assert.equal(stats.senders[0].count, 3);
  assert.ok(stats.medianReplySeconds > 0);
  assert.equal(stats.byHour.length, 24);
});

test('redaction masks emails, links, numbers and sender names', () => {
  const messages = core.parseWhatsApp('12/28/26, 9:03 AM - Maya: mail me at maya@example.com or +880 1712-345678, see https://example.com/x', 'Chat');
  const [redacted] = core.redactMessages(messages);
  assert.equal(redacted.sender, 'Participant 1');
  assert.ok(!redacted.text.includes('maya@example.com'));
  assert.ok(!redacted.text.includes('example.com/x'));
  assert.ok(!redacted.text.includes('1712'));
});

test('markdown and CSV export round-trip through the CSV parser', () => {
  const messages = core.parseWhatsApp(WA, 'Chat');
  const md = core.toMarkdown(messages);
  assert.match(md, /## Chat/);
  assert.match(md, /Maya:/);
  const roundTripped = core.parseCsv(core.toCsv(messages), 'Chat');
  assert.equal(roundTripped.length, messages.length);
});

test('MCP lists tools and answers a stats call', () => {
  const list = handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal(list.result.tools.length, 3);
  const file = path.join(__dirname, '..', 'examples', 'whatsapp.txt');
  const call = handleMessage({
    jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'mx4_stats', arguments: { file } },
  });
  assert.match(call.result.content[0].text, /"totalMessages": 7/);
});

test('web studio imports, searches and exports over HTTP', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const imported = await (await fetch(`${base}/api/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'whatsapp.txt', content: WA }),
    })).json();
    assert.equal(imported.added, 7);
    const found = await (await fetch(`${base}/api/search?q=invoice`)).json();
    assert.equal(found.results.length, 1);
    const exported = await (await fetch(`${base}/api/export?format=md&redact=1`)).text();
    assert.match(exported, /Participant/);
    const home = await (await fetch(`${base}/`)).text();
    assert.match(home, /MX-4/);
  } finally {
    server.close();
  }
});
test('CSV round-trips multiline messages', () => {
  const messages = core.parseWhatsApp(
    '12/28/26, 9:03 AM - Maya: first line\nsecond line, with comma\n12/28/26, 9:04 AM - Ben: ok', 'Chat');
  assert.equal(messages.length, 2);
  const back = core.parseCsv(core.toCsv(messages), 'Chat');
  assert.equal(back.length, 2);
  assert.match(back[0].text, /second line, with comma/);
});
test('JSONL errors name the broken line', () => {
  assert.throws(() => core.parseJsonLines('{"text":"hi"}\nnope'), /JSONL line 2/);
});
test('redaction aliases chat titles and names mentioned in text', () => {
  const messages = core.parseWhatsApp(
    '12/28/26, 9:03 AM - Messages are end-to-end encrypted\n' +
    '12/28/26, 9:04 AM - Maya: Ben, are you coming?\n' +
    '12/28/26, 9:05 AM - Ben: yes Maya', 'Maya & Ben');
  const redacted = core.redactMessages(messages);
  assert.equal(redacted[1].sender, 'Participant 1');
  assert.equal(redacted[2].sender, 'Participant 2');
  assert.match(redacted[1].text, /Participant 2, are you coming/);
  assert.ok(redacted.every((m) => m.chat === 'Chat 1'));
  assert.ok(!core.toMarkdown(redacted).includes('Maya'));
});
