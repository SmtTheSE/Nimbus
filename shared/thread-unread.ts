/** A manual flag stays set until the chat is opened or explicitly marked as read. For replies: the newest one, and the first one not yet seen. */
export type ThreadUnread = { kind: 'manual' } | { kind: 'reply'; messageId: string; firstId?: string };
