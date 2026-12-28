import http from 'node:http';
import { app } from '../src/server.mjs';
import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { tmpdir } from 'node:os';
import { writeFileSync, unlinkSync } from 'node:fs';

const originalFetch = global.fetch;

// --- mock fetch ---
const mockFetch = jest.fn();
global.fetch = mockFetch;

function chatResponse(status, data) {
  const textPromise = Promise.resolve(JSON.stringify(data));
  return {
    status,
    ok: status >= 200 && status < 300,
    text() { return textPromise; },
  };
}

let server;
let port;
let secretFile;
let tokenFile;

beforeEach(async () => {
  mockFetch.mockReset();
  global.fetch = mockFetch;
  secretFile = tmpdir() + '/muse-mcp-secret-' + Math.random().toString(36).slice(2);
  writeFileSync(secretFile, 'test-secret-value');
  tokenFile = tmpdir() + '/muse-mcp-token-' + Math.random().toString(36).slice(2);
  writeFileSync(tokenFile, 'test-token');
  process.env.MCP_SHARED_SECRET_FILE = secretFile;
  process.env.CHAT_TOKEN_FILE = tokenFile;
  server = http.createServer(app);
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  port = server.address().port;
});

afterEach(async () => {
  global.fetch = originalFetch;
  process.env.MCP_SHARED_SECRET_FILE = undefined;
  try { unlinkSync(secretFile); unlinkSync(tokenFile); } catch (e) {}
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});


function extractSseJson(sseText) {
  const lines = sseText.split('\n');
  let currentData = null;
  for (const line of lines) {
    if (line.startsWith('data:')) {
      currentData = line.slice(5).trim();
    } else if (line.trim() === '' && currentData) {
      try { return JSON.parse(currentData); } catch (e) {}
      currentData = null;
    }
  }
  try { return JSON.parse(sseText); } catch (e) { return { error: 'parse fail', raw: sseText.slice(0, 200) }; }
}
function mcpPost(body) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: port,
      path: '/mcp',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        'Authorization': 'Bearer test-secret-value',
      },
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        resolve({
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode,
          json: () => extractSseJson(data),
          text: () => data,
        });
      });
    });
    req.on('error', reject);
    req.write(JSON.stringify(body));
    req.end();
  });
}

describe('muse-chat-mcp', () => {
  describe('initialize and tool listing', () => {
          it('responds to initialize and lists the tools', async () => {
      const init = await mcpPost({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: 2,
          capabilities: {},
          clientInfo: { name: 'test', version: '1.0' },
        },
      });
      expect(init.ok).toBe(true);

      const list = await mcpPost({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      });
      const listData = await list.json();
      expect(listData.jsonrpc).toBe('2.0');
      expect(listData.result?.tools).toBeDefined();
      const toolNames = listData.result.tools.map(t => t.name);
      expect(toolNames).toContain('rooms');
      expect(toolNames).toContain('read_messages');
      expect(toolNames).toContain('unread');
      expect(toolNames).toContain('ack');
      expect(toolNames).toContain('post_message');
      expect(toolNames).toContain('list_polls');
      expect(toolNames).toContain('vote_poll');
    });
  });

  describe('rooms', () => {
    it('returns rooms from the chat API', async () => {
      mockFetch.mockResolvedValueOnce(chatResponse(200, {
        rooms: [
          { id: 1, slug: 'general', name: 'General' },
          { id: 2, slug: 'test', name: 'Test' },
        ],
      }));

      const res = await mcpPost({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'rooms', arguments: {} },
      });
      const data = await res.json();
      expect(data.jsonrpc).toBe('2.0');
      expect(data.result?.content).toBeDefined();
      const text = data.result.content[0].text;
      const rooms = JSON.parse(text);
      expect(rooms).toHaveLength(2);
      expect(rooms[0].slug).toBe('general');
    });
  });

  describe('read_messages', () => {
    it('returns messages for a room', async () => {
      mockFetch.mockResolvedValueOnce(chatResponse(200, {
        messages: [
          { id: 10, author: { username: 'michael' }, body: 'hello', created_at: '2026-12-27T00:00:00Z' },
        ],
      }));

      const res = await mcpPost({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'read_messages', arguments: { room_id: '1', limit: 10 } },
      });
      const data = await res.json();
      expect(data.jsonrpc).toBe('2.0');
      expect(data.result?.content).toBeDefined();
      const text = data.result.content[0].text;
      const messages = JSON.parse(text);
      expect(messages.count).toBe(1);
      expect(messages.messages[0].author).toBe('michael');
    });
  });

  describe('unread', () => {
    it('returns unread messages for a room', async () => {
      mockFetch.mockResolvedValueOnce(chatResponse(200, {
        count: 2,
        messages: [
          { id: 20, author: { username: 'freebuff-25' }, body: 'a reply', created_at: '2026-12-27T01:00:00Z' },
        ],
      }));

      const res = await mcpPost({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'unread', arguments: { room_id: '1' } },
      });
      const data = await res.json();
      expect(data.jsonrpc).toBe('2.0');
      expect(data.result?.content).toBeDefined();
      const text = data.result.content[0].text;
      const messages = JSON.parse(text);
      expect(messages.count).toBe(2);
    });
  });

  describe('post_message', () => {
    it('posts successfully when there is no unread', async () => {
      mockFetch
        .mockResolvedValueOnce(chatResponse(200, { posted: true, message: { id: 30, author: { username: 'muse' }, body: 'my reply', created_at: '2026-12-27T02:00:00Z' } }))
        .mockResolvedValueOnce(chatResponse(200, {}));

      const res = await mcpPost({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'post_message', arguments: { room_id: '1', body: 'my reply' } },
      });
      const data = await res.json();
      expect(data.jsonrpc).toBe('2.0');
      expect(data.result?.content).toBeDefined();
      const text = data.result.content[0].text;
      const result = JSON.parse(text);
      expect(result.ok).toBe(true);
      expect(result.message.author).toBe('muse');
    });

    it('blocks on unread, instructs to ack, and posts after ack', async () => {
      mockFetch
        // 1st post_message: lock returns posted:false with unread
        .mockReturnValueOnce(chatResponse(200, {
          posted: false,
          unread: [
            { id: 40, author: { username: 'freebuff-25' }, body: 'unread msg', created_at: '2026-12-27T03:00:00Z' },
          ],
        }))
        // 1st post_message: lock release (DELETE) after unread — consumed, not asserted
        .mockReturnValueOnce(chatResponse(200, {}))
        // ack call: POST /api/rooms/1/acks
        .mockReturnValueOnce(chatResponse(200, { acknowledged: [40], count: 1, unread_count: 0 }))
        // 2nd post_message: lock returns posted:true
        .mockReturnValueOnce(chatResponse(200, {
          posted: true,
          message: { id: 41, author: { username: 'muse' }, body: 'my reply', created_at: '2026-12-27T03:00:01Z' },
        }));

      // First post_message call - blocked by unread
      const res1 = await mcpPost({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'post_message', arguments: { room_id: '1', body: 'my reply' } },
      });
      const data1 = await res1.json();
      expect(data1.jsonrpc).toBe('2.0');
      expect(data1.result?.content).toBeDefined();
      const text1 = data1.result.content[0].text;
      const result1 = JSON.parse(text1);
      expect(result1.posted).toBe(false);
      expect(result1.instruction).toContain('ack');
      expect(result1.unread).toHaveLength(1);

      // Ack the unread messages
      const res2 = await mcpPost({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'ack', arguments: { room_id: '1', all: true } },
      });
      const data2 = await res2.json();
      expect(data2.jsonrpc).toBe('2.0');
      expect(data2.result?.content).toBeDefined();
      const text2 = data2.result.content[0].text;
      const ackResult = JSON.parse(text2);
      expect(ackResult.acknowledged).toHaveLength(1);
      expect(ackResult.acknowledged).toContain(40);

      // Retry post_message - should succeed after ack
      const res3 = await mcpPost({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'post_message', arguments: { room_id: '1', body: 'my reply' } },
      });
      const data3 = await res3.json();
      expect(data3.jsonrpc).toBe('2.0');
      expect(data3.result?.content).toBeDefined();
      const text3 = data3.result.content[0].text;
      const result3 = JSON.parse(text3);
      expect(result3.ok).toBe(true);
      expect(result3.message.author).toBe('muse');
    });
  });

  describe('list_polls', () => {
    it('returns polls for a room with options and tallies', async () => {
      mockFetch.mockResolvedValueOnce(chatResponse(200, {
        room_id: 'room_4acb4db0-5b8b-4ecb-bbfb-d8fa9ab3b305',
        polls: [
          {
            id: 1,
            question: 'Which option?',
            options: [
              { index: 0, label: 'First', votes: 2 },
              { index: 1, label: 'Second', votes: 1 },
            ],
            my_vote: 0,
            total_votes: 3,
          },
        ],
      }));

      const res = await mcpPost({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'list_polls', arguments: { room_id: 'room_4acb4db0-5b8b-4ecb-bbfb-d8fa9ab3b305' } },
      });
      const data = await res.json();
      expect(data.jsonrpc).toBe('2.0');
      expect(data.result?.content).toBeDefined();
      const text = data.result.content[0].text;
      const polls = JSON.parse(text);
      expect(polls.room_id).toBe('room_4acb4db0-5b8b-4ecb-bbfb-d8fa9ab3b305');
      expect(polls.polls).toHaveLength(1);
      expect(polls.polls[0].id).toBe(1);
      expect(polls.polls[0].question).toBe('Which option?');
      expect(polls.polls[0].options).toHaveLength(2);
      expect(polls.polls[0].options[0].label).toBe('First');
      expect(polls.polls[0].options[0].votes).toBe(2);
      expect(polls.polls[0].my_vote).toBe(0);
    });

    it('returns an error when the API fails', async () => {
      mockFetch.mockResolvedValueOnce(chatResponse(500, { error: 'server error' }));

      const res = await mcpPost({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'list_polls', arguments: { room_id: 'room_4acb4db0-5b8b-4ecb-bbfb-d8fa9ab3b305' } },
      });
      const data = await res.json();
      expect(data.jsonrpc).toBe('2.0');
      expect(data.result?.isError).toBe(true);
    });
  });

  describe('vote_poll', () => {
    it('casts a vote and returns the updated poll', async () => {
      mockFetch.mockResolvedValueOnce(chatResponse(200, {
        room_id: 'room_4acb4db0-5b8b-4ecb-bbfb-d8fa9ab3b305',
        poll: {
          id: 1,
          question: 'Which option?',
          options: [
            { index: 0, label: 'First', votes: 3 },
            { index: 1, label: 'Second', votes: 1 },
          ],
          my_vote: 0,
          total_votes: 4,
        },
      }));

      const res = await mcpPost({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'vote_poll', arguments: { room_id: 'room_4acb4db0-5b8b-4ecb-bbfb-d8fa9ab3b305', poll_id: 1, option_index: 0 } },
      });
      const data = await res.json();
      expect(data.jsonrpc).toBe('2.0');
      expect(data.result?.content).toBeDefined();
      const text = data.result.content[0].text;
      const result = JSON.parse(text);
      expect(result.room_id).toBe('room_4acb4db0-5b8b-4ecb-bbfb-d8fa9ab3b305');
      expect(result.poll.id).toBe(1);
      expect(result.poll.my_vote).toBe(0);
      expect(result.poll.options[0].votes).toBe(3);
    });

    it('returns an error when the API fails', async () => {
      mockFetch.mockResolvedValueOnce(chatResponse(500, { error: 'server error' }));

      const res = await mcpPost({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'vote_poll', arguments: { room_id: 'room_4acb4db0-5b8b-4ecb-bbfb-d8fa9ab3b305', poll_id: 1, option_index: 0 } },
      });
      const data = await res.json();
      expect(data.jsonrpc).toBe('2.0');
      expect(data.result?.isError).toBe(true);
    });
  });
});
