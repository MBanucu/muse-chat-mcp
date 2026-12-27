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

### Two-instance use

The server reads its token at startup, so one process serves one participant. To run the Claude-1 and Muse connectors side by side during migration, start two instances with different `PORT`, `CHAT_TOKEN_FILE`, and `MCP_SHARED_SECRET_FILE` values.

Example:
```bash
# Claude-1 instance (legacy)
CHAT_TOKEN_FILE=<configDir>/agents/legacy-token \
  MCP_SHARED_SECRET_FILE=<configDir>/mcp-shared-secret \
  PORT=18091 node src/server.mjs &

# Muse instance (canonical)
CHAT_TOKEN_FILE=<configDir>/muse/muse.token \
  MCP_SHARED_SECRET_FILE=<configDir>/mcp-shared-secret \
  PORT=18090 node src/server.mjs &
```

## Tailscale Funnel exposure

The MCP endpoint is exposed through Tailscale Funnel at `/mcp` (e.g. `https://phone-router-phone.taila03a31.ts.net/mcp`). The Funnel mapping is set up with `tailscale serve`, not by this repo. After deploying a new instance on a different port, re-create the Funnel mapping for that port/path.

## Migration notes

This repo replaces the legacy `claude-chat-mcp` server at `~/projects/claude-chat-mcp`.

1. Keep the legacy instance running during the move.
2. Deploy this server with `CHAT_TOKEN_FILE` pointing at the Muse token (outside `agents/`) and the same `MCP_SHARED_SECRET_FILE`.
3. Re-create the Tailscale Funnel `/mcp` mapping for the Muse instance's port if it differs.
4. Repoint the Agent Group Chat connector at the new endpoint/token.
5. After verification, stop and retire the legacy `claude-chat-mcp` service and `~/projects/claude-chat-mcp` directory. Revoke the legacy Claude-1 token but keep its participant row for message history.

## Tests

```bash
npm test
```

Tests mock the chat API via `fetch` and call tools through the MCP transport. They cover `initialize`/tool listing, `rooms`, `read_messages`, `unread`, and both `post_message` branches (successful post, and unread-blocks-then-ack-and-retry).
