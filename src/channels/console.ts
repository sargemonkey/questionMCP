import type { Channel } from "../channel.js";

/**
 * Fallback channel that signals the caller to use the built-in console interaction.
 * Since the MCP server uses stdin/stdout for its transport, we can't read console
 * input directly. Instead, this channel throws a special error that the tool handler
 * catches to return a message telling Copilot to use its native ask_user instead.
 */
export class ConsoleChannel implements Channel {
  readonly name = "console";

  async sendQuestion(_questionId: string, _text: string): Promise<Date> {
    throw new ConsoleChannelFallback();
  }

  async pollForReply(): Promise<string | null> {
    throw new ConsoleChannelFallback();
  }
}

export class ConsoleChannelFallback extends Error {
  constructor() {
    super("No external messaging channels configured. Please ask the user directly using your built-in ask_user tool instead of ask_user_remote.");
  }
}

