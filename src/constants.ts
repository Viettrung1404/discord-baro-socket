export const SOCKET_EVENTS = {
  CHAT_MESSAGE: "chat:message",
  CHAT_TYPING: "chat:typing",
  CHAT_JOIN: "chat:join",
  CHAT_LEAVE: "chat:leave",
  PRESENCE_UPDATE: "presence:update",
  PRESENCE_PING: "presence:ping",
  NOTIFICATION: "notification:new",
  CONVERSATION_JOIN: "conversation:join",
  CALL_INCOMING: "call:incoming",
  CALL_ACCEPTED: "call:accepted",
  CALL_DECLINED: "call:declined",
  CALL_ACCEPT: "call:accept",
  CALL_DECLINE: "call:decline",
  CALL_ENDED: "call:ended",
} as const;

export const channelRoom = (channelId: string) => `channel:${channelId}`;
export const serverRoom = (serverId: string) => `server:${serverId}`;
export const conversationRoom = (conversationId: string) => `conversation:${conversationId}`;
