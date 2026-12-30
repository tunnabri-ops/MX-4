'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const core = require('./core');

const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' };

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 25 * 1024 * 1024) { reject(new Error('Import is larger than 25 MB')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createServer(initialMessages = []) {
  let archive = core.createArchive(initialMessages);
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (url.pathname === '/api/import' && req.method === 'POST') {
        const { filename = 'import.txt', content = '', chat } = JSON.parse(await readBody(req) || '{}');
        const parsed = core.parseExport(filename, content, chat);
        const merged = core.mergeArchives(archive, parsed.messages);
        archive = merged.archive;
        return sendJson(res, 200, { format: parsed.format, added: merged.added, duplicates: merged.duplicates, total: archive.messages.length });
      }
      if (url.pathname === '/api/stats') return sendJson(res, 200, core.computeStats(archive.messages));
      if (url.pathname === '/api/search') {
        const p = url.searchParams;
        return sendJson(res, 200, {
          results: core.searchMessages(archive.messages, p.get('q') || '', {
            sender: p.get('sender') || undefined,
            chat: p.get('chat') || undefined,
            kind: p.get('kind') || undefined,
            hasLink: p.get('hasLink') === '1',
            after: p.get('after') || undefined,
            before: p.get('before') || undefined,
            limit: Math.min(Number(p.get('limit')) || 100, 500),
          }),
        });
      }
      if (url.pathname === '/api/export') {
        const format = url.searchParams.get('format') || 'md';
        const messages = url.searchParams.get('redact') === '1'
          ? core.redactMessages(archive.messages) : archive.messages;
        const body = format === 'csv' ? core.toCsv(messages)
          : format === 'json' ? JSON.stringify(core.createArchive(messages), null, 2)
            : core.toMarkdown(messages);
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="mx4-export.${format === 'json' ? 'json' : format}"`,
        });
        return res.end(body);
      }
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const full = path.join(PUBLIC, path.basename(file));
      if (!fs.existsSync(full)) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'text/plain' });
      return res.end(fs.readFileSync(full));
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  });
}

function startServer(port = 4174, messages = []) {
  const server = createServer(messages);
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

module.exports = { createServer, startServer };
