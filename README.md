# discord-socket-server

Standalone realtime Socket.IO server for discord-baro.

## Why this exists

Vercel serverless is not a persistent Socket.IO runtime. This server is a separate Node process that keeps websocket connections, rooms, and in-memory presence alive.

## Quick start

1. Copy `.env.example` to `.env` and fill values.
2. Install dependencies:

```bash
npm install
```

3. Run in dev:

```bash
npm run dev
```

4. Build/start:

```bash
npm run build
npm run start
```

## Required env

- `PORT` default `4001`
- `SOCKET_PATH` default `/api/socket/io`
- `SOCKET_CORS_ORIGINS` comma-separated origins, for example:
  - `https://your-app.vercel.app,http://localhost:3000`
- `CLERK_SECRET_KEY` for token verification
- `SOCKET_INTERNAL_SECRET` secret used by Next.js APIs to publish events

Optional:

- `DEV_BYPASS_AUTH=true` for local testing without Clerk token verification
- `SOCKET_VERBOSE_LOGS=true` to print detailed event logs (joins, typing, call, internal publish)

## Integration with Next app

Set these env variables in your Next app deployment:

- `NEXT_PUBLIC_SOCKET_URL=https://your-realtime-server.example.com`
- `REALTIME_SERVER_URL=https://your-realtime-server.example.com`
- `REALTIME_SERVER_INTERNAL_SECRET=<same as SOCKET_INTERNAL_SECRET>`

The Next app keeps existing local socket logic, but when these envs are set it also publishes realtime events to this standalone server.

## Internal publish API

### POST /internal/events/chat-message

Body:

```json
{
  "room": "channel:abc123",
  "channelId": "abc123",
  "message": { "id": "..." }
}
```

### POST /internal/events/notification

Body:

```json
{
  "room": "channel:abc123",
  "excludeProfileId": "user_123",
  "notification": {
    "serverId": "server_1",
    "channelId": "abc123",
    "messageId": "msg_1",
    "preview": "hello",
    "senderName": "Alice"
  }
}
```

Both endpoints require header:

`Authorization: Bearer <SOCKET_INTERNAL_SECRET>`
