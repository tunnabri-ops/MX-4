#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const core = require('../src/core');
const { startServer } = require('../src/server');
const { runMcp } = require('../src/mcp');

const HELP = `MX-4 — local chat archive hub

Usage:
  mx4 import <export-file> [--chat "Name"] [--out archive.json]
  mx4 search <archive-or-export> "<query>" [--sender Name] [--chat Name]
             [--after YYYY-MM-DD] [--before YYYY-MM-DD] [--links] [--json]
  mx4 stats <archive-or-export> [--json]
  mx4 chats <archive-or-export>
  mx4 export <archive-or-export> --format md|csv|json [--redact] [--out file]
  mx4 serve [archive-or-export] [--port 4174]
  mx4 mcp

Imports WhatsApp .txt, Telegram result.json, generic JSON/JSONL and CSV
exports you already have. MX-4 never signs in to a messaging service and
cannot send messages — it is a read-only archive for your own exports.`;

function flag(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function load(file) {
  return core.parseExport(file, fs.readFileSync(file, 'utf8'));
}

function printMessages(messages) {
  for (const m of messages) {
    const when = m.timestamp ? m.timestamp.slice(0, 16).replace('T', ' ') : 'undated';
    console.log(`[${when}] (${m.chat}) ${m.sender}: ${m.text.replace(/\n/g, ' ')}`);
  }
  console.log(`\n${messages.length} message(s)`);
}

async function main(argv) {
  const [command, ...args] = argv;
  if (!command || command === '--help' || command === '-h') { console.log(HELP); return; }

  if (command === 'mcp') { runMcp(); return; }

  if (command === 'serve') {
    const file = args.find((a) => !a.startsWith('--') && a !== flag(args, '--port'));
    const messages = file ? load(file).messages : [];
    const port = Number(flag(args, '--port')) || 4174;
    await startServer(port, messages);
    console.log(`MX-4 studio at http://127.0.0.1:${port} (${messages.length} messages loaded, local only)`);
    return;
  }

  const file = args[0];
  if (!file) throw new Error(`Missing file.\n\n${HELP}`);
  const { format, messages } = load(file);

  if (command === 'import') {
    const parsed = flag(args, '--chat')
      ? core.parseExport(file, fs.readFileSync(file, 'utf8'), flag(args, '--chat'))
      : { format, messages };
    const archive = core.createArchive(parsed.messages);
    const out = flag(args, '--out') || 'mx4-archive.json';
    fs.writeFileSync(out, `${JSON.stringify(archive, null, 2)}\n`);
    console.log(`Imported ${archive.messages.length} messages (${parsed.format}) -> ${out}`);
    return;
  }

  if (command === 'search') {
    const query = args[1] && !args[1].startsWith('--') ? args[1] : '';
    const results = core.searchMessages(messages, query, {
      sender: flag(args, '--sender'),
      chat: flag(args, '--chat'),
      after: flag(args, '--after'),
      before: flag(args, '--before'),
      hasLink: args.includes('--links'),
      limit: Number(flag(args, '--limit')) || 100,
    });
    if (args.includes('--json')) console.log(JSON.stringify(results, null, 2));
    else printMessages(results);
    return;
  }

  if (command === 'stats') {
    const stats = core.computeStats(messages);
    if (args.includes('--json')) { console.log(JSON.stringify(stats, null, 2)); return; }
    console.log(`Messages: ${stats.totalMessages}  Chats: ${stats.chats.length}  Participants: ${stats.senders.length}`);
    console.log(`Range: ${stats.firstAt || '-'} .. ${stats.lastAt || '-'}  Active days: ${stats.activeDays}`);
    console.log(`Links: ${stats.links}  Media placeholders: ${stats.media}  Avg length: ${stats.averageMessageLength} chars`);
    if (stats.medianReplySeconds !== null) console.log(`Median reply gap: ${stats.medianReplySeconds}s`);
    console.log('\nTop participants:');
    for (const s of stats.senders.slice(0, 10)) console.log(`  ${s.name}: ${s.count}`);
    return;
  }

  if (command === 'chats') {
    const stats = core.computeStats(messages);
    for (const c of stats.chats) console.log(`${c.name}: ${c.count} messages`);
    return;
  }

  if (command === 'export') {
    const outFormat = flag(args, '--format') || 'md';
    const rows = args.includes('--redact') ? core.redactMessages(messages) : messages;
    const body = outFormat === 'csv' ? core.toCsv(rows)
      : outFormat === 'json' ? `${JSON.stringify(core.createArchive(rows), null, 2)}\n`
        : core.toMarkdown(rows);
    const out = flag(args, '--out');
    if (out) { fs.writeFileSync(out, body); console.log(`Wrote ${rows.length} messages -> ${out}`); }
    else process.stdout.write(body);
    return;
  }

  throw new Error(`Unknown command: ${command}\n\n${HELP}`);
}

main(process.argv.slice(2)).catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
