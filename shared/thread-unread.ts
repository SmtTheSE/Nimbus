/** A manual flag stays set until the chat is opened or explicitly marked as read. */
export type ThreadUnread = { kind: 'manual' } | { kind: 'reply'; messageId: string };
