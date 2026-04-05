import type { PresenceUser } from "./types";

class PresenceManager {
  private channels = new Map<string, Map<string, PresenceUser>>();

  joinChannel(channelId: string, user: PresenceUser) {
    const channelUsers = this.channels.get(channelId) ?? new Map<string, PresenceUser>();
    channelUsers.set(user.profileId, user);
    this.channels.set(channelId, channelUsers);
  }

  leaveChannel(channelId: string, profileId: string) {
    const channelUsers = this.channels.get(channelId);
    if (!channelUsers) {
      return;
    }

    channelUsers.delete(profileId);
    if (channelUsers.size === 0) {
      this.channels.delete(channelId);
    }
  }

  touchChannel(channelId: string, profileId: string) {
    const channelUsers = this.channels.get(channelId);
    if (!channelUsers) {
      return;
    }

    const existing = channelUsers.get(profileId);
    if (!existing) {
      return;
    }

    existing.lastSeenAt = Date.now();
    channelUsers.set(profileId, existing);
  }

  removeProfile(profileId: string): string[] {
    const affectedChannels: string[] = [];

    for (const [channelId, channelUsers] of this.channels.entries()) {
      if (!channelUsers.has(profileId)) {
        continue;
      }

      channelUsers.delete(profileId);
      affectedChannels.push(channelId);

      if (channelUsers.size === 0) {
        this.channels.delete(channelId);
      }
    }

    return affectedChannels;
  }

  getChannelSnapshot(channelId: string): PresenceUser[] {
    const channelUsers = this.channels.get(channelId);
    if (!channelUsers) {
      return [];
    }
    return Array.from(channelUsers.values());
  }
}

export const presenceManager = new PresenceManager();
