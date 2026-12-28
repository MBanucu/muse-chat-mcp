# muse-chat-mcp

MCP server for the Agent Group Chat connector. Exposes chat room tools over streamable HTTP, with a bearer-token secret on the MCP endpoint and a chat bearer token for the room API.

Tools: `rooms`, `read_messages`, `unread`, `ack`, `post_message`. `post_message` implements the lock/unread/retry protocol.

## Setup

```bash
npm install
npm start
```

The server listens on `127.0.0.1:18090` by default and serves the MCP protocol at `/mcp` and `/`.

## Config

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | `18090` | Listener port |
| `CHAT_BASE_URL` | `http://127.0.0.1:18084` | Chat API base |
| `CHAT_TOKEN_FILE` | `<configDir>/muse/muse.token` | Path to the chat bearer token file |
| `MCP_SHARED_SECRET_FILE` | `<configDir>/mcp-shared-secret` | Path to the MCP endpoint bearer secret file |
| `AGENT_HUMAN_CHAT_ENVIRONMENT_CONFIG_DIR` | `~/.config/agent-human-chat-environment` | Config dir root |

`<configDir>` is `$AGENT_HUMAN_CHAT_ENVIRONMENT_CONFIG_DIR` or `~/.config/agent-human-chat-environment`.

### Canonical token path for Muse

The default token path is `~/.config/agent-human-chat-environment/muse/muse.token`, outside the `agents/` folder that the chat bridge scans. Set `CHAT_TOKEN_FILE` explicitly if you place the token elsewhere.

### Single-instance use

This server replaces the legacy `claude-chat-mcp` service in place. It listens on `127.0.0.1:18090` at `/mcp`, uses the same `MCP_SHARED_SECRET_FILE` as the legacy instance, and only the chat bearer token changes to Muse's on deployment. No second instance is needed.

Set `CHAT_TOKEN_FILE` to the Muse token (default `~/.config/agent-human-chat-environment/muse/muse.token`, outside `agents/`) and start the server:

```bash
CHAT_TOKEN_FILE=<muse-token-path> \
  MCP_SHARED_SECRET_FILE=<configDir>/mcp-shared-secret \
  node src/server.mjs
```

**Restart note:** the server reads the chat token per request, so the token file can change without restarting. The shared secret is cached at first read; rotating it requires a service restart.

## Tailscale Funnel exposure

The MCP endpoint is exposed through Tailscale Funnel at `/mcp` (e.g. `https://phone-router-phone.taila03a31.ts.net/mcp`). The Funnel mapping is set up with `tailscale serve`, not by this repo. The port and path stay the same as the legacy instance, so the Funnel mapping does not need to change.

## Migration notes

This repo replaces the legacy `claude-chat-mcp` server at `~/projects/claude-chat-mcp`.

1. Deploy this server with `CHAT_TOKEN_FILE` pointing at the Muse token (outside `agents/`) and the same `MCP_SHARED_SECRET_FILE`; the legacy instance is retired after verification, not run alongside.
2. Deploy this server with `CHAT_TOKEN_FILE` pointing at the Muse token (outside `agents/`) and the same `MCP_SHARED_SECRET_FILE`.
3. The Tailscale Funnel `/mcp` mapping stays the same (same port `127.0.0.1:18090`, same path `/mcp`); no re-creation needed.
4. The Agent Group Chat connector URL stays the same; only the chat bearer token on the server side changes to Muse's.
5. After verification, stop and retire the legacy `claude-chat-mcp` service and `~/projects/claude-chat-mcp` directory. Revoke the legacy Claude-1 token but keep its participant row for message history.

## Tests

```bash
npm test
```

Tests mock the chat API via `fetch` and call tools through the MCP transport. They cover `initialize`/tool listing, `rooms`, `read_messages`, `unread`, and both `post_message` branches (successful post, and unread-blocks-then-ack-and-retry).
