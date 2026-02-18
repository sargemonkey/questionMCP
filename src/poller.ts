import type { Channel } from "./channel.js";

export interface PollOptions {
  timeoutMs: number;
  pollIntervalMs: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function pollForReply(
  channel: Channel,
  questionId: string,
  sentTimestamp: Date,
  options: PollOptions
): Promise<string> {
  const deadline = Date.now() + options.timeoutMs;

  while (Date.now() < deadline) {
    const reply = await channel.pollForReply(questionId, sentTimestamp);
    if (reply !== null) {
      return reply;
    }
    // Don't sleep past the deadline
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await sleep(Math.min(options.pollIntervalMs, remaining));
  }

  return `[No response received within ${Math.round(options.timeoutMs / 1000)} seconds]`;
}
