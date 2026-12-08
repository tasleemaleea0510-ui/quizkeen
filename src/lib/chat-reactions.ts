/**
 * Chat reactions.
 *
 * There is no reactions table (and adding one would need a migration on every
 * deployment), so a reaction is an `Activity` row whose action is
 * `chat-react:<messageId>:<emoji>`. That keeps the whole feature inside tables
 * the app already has, and it means a reaction is automatically removed with
 * the account that left it.
 *
 * Both sides import this file: the server validates against the same list the
 * buttons are drawn from, so a hand-crafted request cannot write arbitrary text
 * into the activity log.
 */

export const CHAT_REACTIONS = ["👍", "❤️", "😂", "🔥", "🎉", "😮"] as const;
export type ChatReaction = (typeof CHAT_REACTIONS)[number];

const PREFIX = "chat-react:";

export function reactionAction(messageId: string, emoji: string): string {
  return `${PREFIX}${messageId}:${emoji}`;
}

export function isReactionAction(action: string): boolean {
  return action.startsWith(PREFIX);
}

/** Split a stored reaction action back into its message and emoji. */
export function parseReactionAction(action: string): { messageId: string; emoji: string } | null {
  if (!action.startsWith(PREFIX)) return null;
  const rest = action.slice(PREFIX.length);
  // A UUID never contains a colon, so the first one separates id from emoji.
  const split = rest.indexOf(":");
  if (split <= 0 || split === rest.length - 1) return null;
  return { messageId: rest.slice(0, split), emoji: rest.slice(split + 1) };
}

export function isAllowedReaction(emoji: string): boolean {
  return (CHAT_REACTIONS as readonly string[]).includes(emoji);
}
