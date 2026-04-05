import "dotenv/config";

import http from "http";
import express from "express";
import cors from "cors";
import { Server as IOServer } from "socket.io";

import { authenticateSocket } from "./auth";
import { SOCKET_EVENTS, channelRoom, conversationRoom, serverRoom } from "./constants";
import { presenceManager } from "./presence";
import type { NotificationPayload, TypedSocket } from "./types";

type ChatRoomPayload = {
  serverId?: string;
  channelId?: string;
};

type ConversationJoinPayload = {
  conversationId?: string;
};

type ChatTypingPayload = {
  channelId?: string;
  isTyping?: boolean;
};

type CallInitiatePayload = {
  conversationId?: string;
  [key: string]: unknown;
};

type CallActionPayload = {
  callId?: string;
  conversationId?: string;
};

type CallEndPayload = {
  conversationId?: string;
  timestamp?: number;
};

const PORT = Number(process.env.PORT || 4001);
const SOCKET_PATH = process.env.SOCKET_PATH || "/api/socket/io";
const ALLOWED_ORIGINS = (process.env.SOCKET_CORS_ORIGINS || "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const INTERNAL_SECRET = process.env.SOCKET_INTERNAL_SECRET || "";
const VERBOSE_LOGS = process.env.SOCKET_VERBOSE_LOGS === "true";

const toLogSuffix = (payload?: unknown): string => {
  if (typeof payload === "undefined") {
    return "";
  }

  try {
    return ` ${JSON.stringify(payload)}`;
  } catch {
    return ' {"warning":"failed-to-serialize-log-payload"}';
  }
};

const logInfo = (event: string, payload?: unknown) => {
  console.log(`[realtime][${new Date().toISOString()}][info] ${event}${toLogSuffix(payload)}`);
};

const logDebug = (event: string, payload?: unknown) => {
  if (!VERBOSE_LOGS) {
    return;
  }

  console.log(`[realtime][${new Date().toISOString()}][debug] ${event}${toLogSuffix(payload)}`);
};

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(cors({ origin: ALLOWED_ORIGINS, credentials: true }));

app.get("/healthz", (_req, res) => {
  res.status(200).json({ ok: true, service: "discord-socket-server" });
});

const requireInternalSecret: express.RequestHandler = (req, res, next) => {
  if (!INTERNAL_SECRET) {
    logInfo("internal.auth.misconfigured", { path: req.path, reason: "missing SOCKET_INTERNAL_SECRET" });
    return res.status(500).json({ error: "SOCKET_INTERNAL_SECRET is missing" });
  }

  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (!token || token !== INTERNAL_SECRET) {
    logInfo("internal.auth.unauthorized", {
      path: req.path,
      hasAuthorizationHeader: Boolean(authHeader),
    });
    return res.status(401).json({ error: "Unauthorized" });
  }

  return next();
};

const httpServer = http.createServer(app);

const io = new IOServer(httpServer, {
  path: SOCKET_PATH,
  addTrailingSlash: false,
  transports: ["websocket"],
  pingTimeout: 20000,
  pingInterval: 20000,
  cors: {
    origin: ALLOWED_ORIGINS,
    credentials: true,
  },
});

const emitPresenceSnapshot = (channelId: string) => {
  const users = presenceManager.getChannelSnapshot(channelId);
  io.to(channelRoom(channelId)).emit(SOCKET_EVENTS.PRESENCE_UPDATE, {
    channelId,
    users,
  });

  logDebug("presence.snapshot.emitted", {
    channelId,
    onlineCount: users.length,
  });
};

io.use((socket, next) => {
  void authenticateSocket(socket as TypedSocket, next);
});

io.on("connection", (socket: TypedSocket) => {
  const profileId = socket.data.profileId;
  socket.join(`profile:${profileId}`);

  logInfo("socket.connected", {
    socketId: socket.id,
    profileId,
    transport: socket.conn.transport.name,
  });

  socket.on(SOCKET_EVENTS.CHAT_JOIN, ({ serverId, channelId }: ChatRoomPayload) => {
    if (!serverId || !channelId) {
      logDebug("chat.join.skipped", {
        socketId: socket.id,
        profileId,
        serverId,
        channelId,
      });
      return;
    }

    socket.data.serverIds.add(serverId);
    socket.data.channelIds.add(channelId);

    socket.join(serverRoom(serverId));
    socket.join(channelRoom(channelId));

    presenceManager.joinChannel(channelId, {
      profileId,
      displayName: socket.data.displayName || "User",
      avatarUrl: socket.data.avatarUrl,
      lastSeenAt: Date.now(),
    });

    logDebug("chat.join.received", {
      socketId: socket.id,
      profileId,
      serverId,
      channelId,
    });

    emitPresenceSnapshot(channelId);
  });

  socket.on(SOCKET_EVENTS.CHAT_LEAVE, ({ serverId, channelId }: ChatRoomPayload) => {
    if (!serverId || !channelId) {
      logDebug("chat.leave.skipped", {
        socketId: socket.id,
        profileId,
        serverId,
        channelId,
      });
      return;
    }

    socket.leave(channelRoom(channelId));
    socket.data.channelIds.delete(channelId);
    socket.data.serverIds.delete(serverId);

    presenceManager.leaveChannel(channelId, profileId);

    logDebug("chat.leave.received", {
      socketId: socket.id,
      profileId,
      serverId,
      channelId,
    });

    emitPresenceSnapshot(channelId);
  });

  socket.on(SOCKET_EVENTS.CONVERSATION_JOIN, ({ conversationId }: ConversationJoinPayload) => {
    if (!conversationId) {
      logDebug("conversation.join.skipped", {
        socketId: socket.id,
        profileId,
      });
      return;
    }

    socket.join(conversationRoom(conversationId));

    logDebug("conversation.join.received", {
      socketId: socket.id,
      profileId,
      conversationId,
    });
  });

  socket.on(SOCKET_EVENTS.CHAT_TYPING, ({ channelId, isTyping }: ChatTypingPayload) => {
    if (!channelId) {
      logDebug("chat.typing.skipped", {
        socketId: socket.id,
        profileId,
      });
      return;
    }

    presenceManager.touchChannel(channelId, profileId);

    logDebug("chat.typing.received", {
      socketId: socket.id,
      profileId,
      channelId,
      isTyping: Boolean(isTyping),
    });

    socket.to(channelRoom(channelId)).emit(SOCKET_EVENTS.CHAT_TYPING, {
      channelId,
      profileId,
      displayName: socket.data.displayName || "User",
      isTyping: Boolean(isTyping),
      emittedAt: Date.now(),
    });
  });

  socket.on(SOCKET_EVENTS.PRESENCE_PING, () => {
    logDebug("presence.ping.received", {
      socketId: socket.id,
      profileId,
      joinedChannelCount: socket.data.channelIds.size,
    });

    socket.data.channelIds.forEach((channelId) => {
      presenceManager.touchChannel(channelId, profileId);
      emitPresenceSnapshot(channelId);
    });
  });

  socket.on("call:initiate", ({ conversationId, ...rest }: CallInitiatePayload) => {
    if (!conversationId) {
      logDebug("call.initiate.skipped", {
        socketId: socket.id,
        profileId,
      });
      return;
    }

    const callId = `call-${Date.now()}`;
    const serverId = typeof rest.serverId === "string" ? rest.serverId : undefined;
    const calleeId = typeof rest.calleeId === "string" ? rest.calleeId : undefined;
    const callerMemberId =
      typeof rest.callerMemberId === "string" ? rest.callerMemberId : undefined;

    logInfo("call.initiate.received", {
      socketId: socket.id,
      profileId,
      conversationId,
      callId,
      serverId,
      calleeId,
      callerMemberId,
    });

    socket.to(conversationRoom(conversationId)).emit(SOCKET_EVENTS.CALL_INCOMING, {
      callId,
      callerId: profileId,
      conversationId,
      timestamp: Date.now(),
      ...rest,
    });

    logDebug("call.incoming.emitted", {
      callId,
      conversationId,
      serverId,
      calleeId,
      callerMemberId,
    });
  });

  socket.on("call:accept", ({ callId, conversationId }: CallActionPayload) => {
    if (!conversationId) {
      logDebug("call.accept.skipped", {
        socketId: socket.id,
        profileId,
        callId,
      });
      return;
    }

    logInfo("call.accept.received", {
      socketId: socket.id,
      profileId,
      callId,
      conversationId,
    });

    socket.to(conversationRoom(conversationId)).emit(SOCKET_EVENTS.CALL_ACCEPTED, { callId, conversationId });
  });

  socket.on("call:decline", ({ callId, conversationId }: CallActionPayload) => {
    if (!conversationId) {
      logDebug("call.decline.skipped", {
        socketId: socket.id,
        profileId,
        callId,
      });
      return;
    }

    logInfo("call.decline.received", {
      socketId: socket.id,
      profileId,
      callId,
      conversationId,
    });

    socket.to(conversationRoom(conversationId)).emit(SOCKET_EVENTS.CALL_DECLINED, { callId, conversationId });
  });

  socket.on("call:end", ({ conversationId, timestamp }: CallEndPayload) => {
    if (!conversationId) {
      logDebug("call.end.skipped", {
        socketId: socket.id,
        profileId,
      });
      return;
    }

    logInfo("call.end.received", {
      socketId: socket.id,
      profileId,
      conversationId,
    });

    socket.to(conversationRoom(conversationId)).emit(SOCKET_EVENTS.CALL_ENDED, {
      conversationId,
      timestamp: timestamp || Date.now(),
    });
  });

  socket.on("disconnect", () => {
    const affectedChannels = presenceManager.removeProfile(profileId);
    affectedChannels.forEach((channelId) => emitPresenceSnapshot(channelId));

    logInfo("socket.disconnected", {
      socketId: socket.id,
      profileId,
      affectedChannelCount: affectedChannels.length,
    });
  });
});

app.post("/internal/events/chat-message", requireInternalSecret, (req, res) => {
  const { room, channelId, message } = req.body as {
    room?: string;
    channelId?: string;
    message?: unknown;
  };

  if (!room || !channelId || !message) {
    return res.status(400).json({ error: "room, channelId, message are required" });
  }

  const messageId =
    typeof message === "object" && message !== null && "id" in (message as Record<string, unknown>)
      ? String((message as Record<string, unknown>).id)
      : null;

  logInfo("internal.chat-message.received", {
    room,
    channelId,
    messageId,
  });

  io.to(room).emit(SOCKET_EVENTS.CHAT_MESSAGE, { channelId, message });

  logDebug("internal.chat-message.emitted", {
    room,
    channelId,
    messageId,
    targetSocketCount: io.sockets.adapter.rooms.get(room)?.size || 0,
  });

  return res.status(200).json({ ok: true });
});

app.post("/internal/events/notification", requireInternalSecret, (req, res) => {
  const { room, notification, excludeProfileId } = req.body as {
    room?: string;
    notification?: NotificationPayload;
    excludeProfileId?: string;
  };

  if (!room || !notification) {
    return res.status(400).json({ error: "room and notification are required" });
  }

  logInfo("internal.notification.received", {
    room,
    excludeProfileId,
    serverId: notification.serverId,
    channelId: notification.channelId,
    messageId: notification.messageId,
  });

  const roomSockets = io.sockets.adapter.rooms.get(room);
  if (!roomSockets) {
    logDebug("internal.notification.no-target-room", {
      room,
      excludeProfileId,
    });

    return res.status(200).json({ ok: true, delivered: 0 });
  }

  let delivered = 0;
  roomSockets.forEach((socketId) => {
    const target = io.sockets.sockets.get(socketId) as TypedSocket | undefined;
    if (!target) {
      return;
    }

    if (excludeProfileId && target.data.profileId === excludeProfileId) {
      return;
    }

    target.emit(SOCKET_EVENTS.NOTIFICATION, notification);
    delivered += 1;
  });

  logInfo("internal.notification.emitted", {
    room,
    excludeProfileId,
    delivered,
    serverId: notification.serverId,
    channelId: notification.channelId,
    messageId: notification.messageId,
  });

  return res.status(200).json({ ok: true, delivered });
});

httpServer.listen(PORT, () => {
  logInfo("server.started", {
    port: PORT,
    socketPath: SOCKET_PATH,
    corsOrigins: ALLOWED_ORIGINS,
    verboseLogs: VERBOSE_LOGS,
  });
});
