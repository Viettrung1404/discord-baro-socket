import type { ExtendedError } from "socket.io";
import type { TypedSocket } from "./types";
import { verifyToken } from "@clerk/backend";

const DEV_BYPASS_AUTH = process.env.DEV_BYPASS_AUTH === "true";

const extractBearerToken = (header?: string): string | null => {
  if (!header) {
    return null;
  }
  if (!header.toLowerCase().startsWith("bearer ")) {
    return null;
  }
  return header.slice(7).trim() || null;
};

export const authenticateSocket = async (
  socket: TypedSocket,
  next: (err?: ExtendedError) => void,
) => {
  try {
    if (DEV_BYPASS_AUTH) {
      const fallbackProfileId = String(socket.handshake.auth?.profileId || socket.id);
      socket.data.profileId = fallbackProfileId;
      socket.data.displayName = String(socket.handshake.auth?.displayName || "Dev User");
      socket.data.avatarUrl = null;
      socket.data.serverIds = new Set();
      socket.data.channelIds = new Set();
      return next();
    }

    const tokenFromAuth = typeof socket.handshake.auth?.token === "string"
      ? socket.handshake.auth.token
      : null;

    const tokenFromHeader = extractBearerToken(
      typeof socket.handshake.headers?.authorization === "string"
        ? socket.handshake.headers.authorization
        : undefined,
    );

    const token = tokenFromAuth || tokenFromHeader;

    if (!token) {
      return next(new Error("Unauthorized: missing token"));
    }

    const secretKey = process.env.CLERK_SECRET_KEY;
    if (!secretKey) {
      return next(new Error("Server misconfigured: missing CLERK_SECRET_KEY"));
    }

    const payload = await verifyToken(token, { secretKey });
    if (!payload?.sub) {
      return next(new Error("Unauthorized: invalid token"));
    }

    socket.data.profileId = payload.sub;
    socket.data.displayName = typeof payload.name === "string" ? payload.name : undefined;
    socket.data.avatarUrl = null;
    socket.data.serverIds = new Set();
    socket.data.channelIds = new Set();

    return next();
  } catch (error) {
    console.error("[SOCKET_AUTH] Failed", error);
    return next(new Error("Unauthorized"));
  }
};
