import type { Socket } from "socket.io";

export type PresenceUser = {
  profileId: string;
  displayName: string;
  avatarUrl?: string | null;
  role?: string;
  lastSeenAt: number;
};

export type NotificationPayload = {
  serverId: string;
  channelId: string;
  messageId: string;
  preview: string;
  senderName?: string;
};

export type SocketData = {
  profileId: string;
  displayName?: string;
  avatarUrl?: string | null;
  serverIds: Set<string>;
  channelIds: Set<string>;
};

export type TypedSocket = Socket<any, any, any, SocketData>;
