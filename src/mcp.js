'use strict';

const fs = require('node:fs');
const core = require('./core');

const TOOLS = [
  {
    name: 'mx4_search',
    description: 'Search a local MX-4 archive file (or a raw chat export) for messages matching a query.',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'Path to an MX-4 archive JSON or a chat export file' },
        query: { type: 'string' },
        sender: { type: 'string' },
        limit: { type: 'number' },
      },
      required: ['file', 'query'],
    },
  },
  {
    name: 'mx4_stats',
    description: 'Message, sender, chat, link and activity statistics for a local chat archive.',
    inputSchema: {
      type: 'object',
      properties: { file: { type: 'string' } },
      required: ['file'],
    },
  },
  {
    name: 'mx4_chats',
    description: 'List chats and participants in a local chat archive with message counts.',
    inputSchema: {
      type: 'object',
      properties: { file: { type: 'string' } },
      required: ['file'],
    },
  },
];

function loadMessages(file) {
  const content = fs.readFileSync(file, 'utf8');
  return core.parseExport(file, content).messages;
}

function callTool(name, args = {}) {
  const messages = loadMessages(args.file);
  if (name === 'mx4_search') {
    return core.searchMessages(messages, args.query || '', { sender: args.sender, limit: args.limit || 50 });
  }
  if (name === 'mx4_stats') {
    const { byDay, ...stats } = core.computeStats(messages);
    return stats;
  }
  if (name === 'mx4_chats') {
    const stats = core.computeStats(messages);
    return { chats: stats.chats, participants: stats.senders };
  }
  throw new Error(`Unknown tool: ${name}`);
}

function handleMessage(msg) {
  if (!msg || msg.jsonrpc !== '2.0') return null;
  if (msg.method === 'initialize') {
    return {
      jsonrpc: '2.0', id: msg.id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'mx4', version: '1.0.0' },
      },
    };
  }
  if (msg.method === 'tools/list') return { jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } };
  if (msg.method === 'tools/call') {
    try {
      const value = callTool(msg.params.name, msg.params.arguments || {});
      return {
        jsonrpc: '2.0', id: msg.id,
        result: { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0', id: msg.id,
        result: { isError: true, content: [{ type: 'text', text: err.message }] },
      };
    }
  }
  if (msg.method === 'notifications/initialized') return null;
  return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } };
}

function runMcp(input = process.stdin, output = process.stdout) {
  let buffer = '';
  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      let response = null;
      try { response = handleMessage(JSON.parse(line)); } catch { response = null; }
      if (response) output.write(`${JSON.stringify(response)}\n`);
    }
  });
}

module.exports = { TOOLS, callTool, handleMessage, runMcp };
