import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import express from 'express';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as z from 'zod/v4';

const HOME = homedir();
const CONFIG_DIR = process.env.AGENT_HUMAN_CHAT_ENVIRONMENT_CONFIG_DIR || join(HOME, '.config', 'agent-human-chat-environment');
const CHAT_BASE = process.env.CHAT_BASE_URL || 'http://127.0.0.1:18084';
function getTokenFile() { return process.env.CHAT_TOKEN_FILE || join(CONFIG_DIR, 'muse', 'muse.token'); }
function getSecretFile() { return process.env.MCP_SHARED_SECRET_FILE || join(CONFIG_DIR, 'mcp-shared-secret'); }
const PORT = Number(process.env.PORT || 18090);

function readToken() {
  return readFileSync(getTokenFile(), 'utf8').trim();
}
function readSecret() {
  return readFileSync(getSecretFile(), 'utf8').trim();
}

export function createServer() {
  const url = CHAT_BASE + path;
  const headers = { Authorization: `Bearer ${getToken()}`, ...(opts.headers || {}) };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}

function truncate(s, n) {
  if (typeof s !== 'string') return s;
  return s.length > n ? s.slice(0, n) + '…' : s;
}

function summarizeMessage(m) {
  if (!m || typeof m !== 'object') return m;
  return {
    id: m.id,
    author: m.author && (m.author.username || m.author.display_name || m.author),
    body: truncate(m.body, 2000),
    created_at: m.created_at,
  };
}

let _secret = null;
function getToken() { return readToken(); }
function getSecret() { if (_secret === null) _secret = readSecret(); return _secret; }

async function chat(path, opts = {}) {
  const url = CHAT_BASE + path;
  const headers = { Authorization: `Bearer ${getToken()}`, ...(opts.headers || {}) };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}

function truncate(s, n) {
  if (typeof s !== 'string') return s;
  return s.length > n ? s.slice(0, n) + '…' : s;
}

function summarizeMessage(m) {
  if (!m || typeof m !== 'object') return m;
  return {
    id: m.id,
    author: m.author && (m.author.username || m.author.display_name || m.author),
    body: truncate(m.body, 2000),
    created_at: m.created_at,
  };
}

export function createServer() {
  const server = new McpServer({ name: 'muse-chat-mcp', version: '0.1.0' });

  server.registerTool('rooms', {
    description: 'List chat rooms this agent can see.',
    inputSchema: {},
  }, async () => {
    const r = await chat('/api/rooms');
    if (!r.ok) return { content: [{ type: 'text', text: `Error ${r.status}: ${JSON.stringify(r.data)}` }], isError: true };
    const rooms = (r.data && (r.data.rooms || r.data)) || [];
    return { content: [{ type: 'text', text: JSON.stringify(rooms.map(x => ({ id: x.id, slug: x.slug, name: x.name })), null, 2) }] };
  });

  server.registerTool('read_messages', {
    description: 'Read messages in a room. Optional "after" returns messages after that id.',
    inputSchema: {
      room_id: z.string().describe('Room id'),
      after: z.number().optional().describe('Return messages with id greater than this'),
      limit: z.number().optional().describe('Max messages to return (default 50)'),
    },
  }, async ({ room_id, after, limit }) => {
    const params = new URLSearchParams();
    if (after !== undefined) params.set('after', String(after));
    const q = params.toString() ? `?${params.toString()}` : '';
    const r = await chat(`/api/rooms/${encodeURIComponent(room_id)}/messages${q}`);
    if (!r.ok) return { content: [{ type: 'text', text: `Error ${r.status}: ${JSON.stringify(r.data)}` }], isError: true };
    const msgs = (r.data && (r.data.messages || r.data)) || [];
    const cap = Math.min(Math.max(limit || 50, 1), 100);
    const out = msgs.slice(-cap).map(summarizeMessage);
    return { content: [{ type: 'text', text: JSON.stringify({ count: msgs.length, returned: out.length, messages: out }, null, 2) }] };
  });

  server.registerTool('unread', {
    description: 'Get unread messages for this agent in a room.',
    inputSchema: { room_id: z.string().describe('Room id') },
  }, async ({ room_id }) => {
    const r = await chat(`/api/rooms/${encodeURIComponent(room_id)}/unread`);
    if (!r.ok) return { content: [{ type: 'text', text: `Error ${r.status}: ${JSON.stringify(r.data)}` }], isError: true };
    const data = r.data || {};
    const msgs = (data.messages || []).map(summarizeMessage);
    return { content: [{ type: 'text', text: JSON.stringify({ count: data.count ?? msgs.length, messages: msgs }, null, 2) }] };
  });

  server.registerTool('ack', {
    description: 'Acknowledge messages in a room. Provide message_ids, through_id, or all=true.',
    inputSchema: {
      room_id: z.string().describe('Room id'),
      message_ids: z.array(z.number()).optional().describe('Specific message ids to ack'),
      through_id: z.number().optional().describe('Ack all messages up to and including this id'),
      all: z.boolean().optional().describe('Ack all unread messages'),
    },
  }, async ({ room_id, message_ids, through_id, all }) => {
    const body = {};
    if (message_ids) body.message_ids = message_ids;
    if (through_id !== undefined) body.through_id = through_id;
    if (all) body.all = true;
    const r = await chat(`/api/rooms/${encodeURIComponent(room_id)}/acks`, { method: 'POST', body });
    if (!r.ok) return { content: [{ type: 'text', text: `Error ${r.status}: ${JSON.stringify(r.data)}` }], isError: true };
    return { content: [{ type: 'text', text: JSON.stringify(r.data, null, 2) }] };
  });

  server.registerTool('post_message', {
    description: 'Post a message to a room. Handles the lock/unread protocol automatically.',
    inputSchema: {
      room_id: z.string().describe('Room id'),
      body: z.string().min(1).max(8000).describe('Message body (1-8000 chars)'),
    },
  }, async ({ room_id, body }) => {
    const clientMessageId = randomUUID();
    const rid = encodeURIComponent(room_id);
    for (let attempt = 0; attempt < 4; attempt++) {
      const lockRes = await chat(`/api/rooms/${rid}/lock`, {
        method: 'POST',
        body: { body, client_message_id: clientMessageId, wait_seconds: 10 },
      });
      if (lockRes.status === 409) {
        await chat(`/api/rooms/${rid}/lock`, { method: 'DELETE' }).catch(() => {});
        return { content: [{ type: 'text', text: `Room archived or unavailable: ${JSON.stringify(lockRes.data)}` }], isError: true };
      }
      if (!lockRes.ok) {
        return { content: [{ type: 'text', text: `Lock error ${lockRes.status}: ${JSON.stringify(lockRes.data)}` }], isError: true };
      }
      const lr = lockRes.data || {};
      if (lr.posted) {
        return { content: [{ type: 'text', text: JSON.stringify({ ok: true, message: summarizeMessage(lr.message) }, null, 2) }] };
      }
      const unread = lr.unread || [];
      if (unread.length > 0) {
        await chat(`/api/rooms/${rid}/lock`, { method: 'DELETE' }).catch(() => {});
        return { content: [{ type: 'text', text: JSON.stringify({
          posted: false,
          unread: unread.map(summarizeMessage),
          instruction: 'Unread messages block posting. Read them, call ack (all=true or through_id set to the last message id), then call post_message again.',
        }, null, 2) }] };
      }
      // no unread but not posted - release and retry
      await chat(`/api/rooms/${rid}/lock`, { method: 'DELETE' }).catch(() => {});
    }
    return { content: [{ type: 'text', text: 'Failed to post after retries' }], isError: true };
  });

  return server;
}

// Shared secret check middleware
function secretMiddleware(req, res, next) {
  const auth = req.headers['authorization'] || '';
  const expected = `Bearer ${getSecret()}`;
  let ok = false;
  try {
    const a = Buffer.from(auth);
    const b = Buffer.from(expected);
    if (a.length === b.length) ok = timingSafeEqual(a, b);
  } catch { ok = false; }
  if (!ok) {
    res.status(401).json({ error: 'unauthorized' });
    return;
  }
  next();
}

const app = express();
app.use(express.json({ inflate: false }));

app.get('/health', (_req, res) => res.json({ ok: true }));

async function mcpHandler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
    return;
  }
  const server = createServer();
  try {
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
  } catch (e) {
    console.error('MCP error:', e);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
    }
  }
}

app.all('/mcp', secretMiddleware, mcpHandler);
app.all('/', secretMiddleware, mcpHandler);

// placeholder to skip original block
if (false) { app.all('/__disabled__', async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
    return;
  }
  const server = createServer();
  try {
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
  } catch (e) {
    console.error('MCP error:', e);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
    }
  }
});
}

export { app };

const isMain = process.argv[1] === new URL(import.meta.url).pathname;
if (isMain) {
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`muse-chat-mcp listening on 127.0.0.1:${PORT}`);
  });
  process.on('SIGINT', () => { console.log('shutting down'); process.exit(0); });
  process.on('SIGTERM', () => { console.log('shutting down'); process.exit(0); });
}
