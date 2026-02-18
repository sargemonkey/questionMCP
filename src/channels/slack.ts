import { WebClient } from "@slack/web-api";
import type { Channel } from "../channel.js";
import type { SlackChannelConfig } from "../config.js";

export class SlackChannel implements Channel {
  readonly name = "slack";
  private client: WebClient;
  private channelId: string;
  private botUserId: string | null = null;

  constructor(config: SlackChannelConfig) {
    this.client = new WebClient(config.botToken);
    this.channelId = config.channelId;
  }

  private async getBotUserId(): Promise<string> {
    if (!this.botUserId) {
      const auth = await this.client.auth.test();
      this.botUserId = auth.user_id as string;
    }
    return this.botUserId;
  }

  async sendQuestion(questionId: string, text: string): Promise<Date> {
    const message = `[Q-${questionId}] ${text}`;
    // Capture timestamp before sending to avoid missing fast replies
    const sentTimestamp = new Date(Date.now() - 2000);
    await this.client.chat.postMessage({
      channel: this.channelId,
      text: message,
    });
    return sentTimestamp;
  }

  async pollForReply(
    _questionId: string,
    sentTimestamp: Date
  ): Promise<string | null> {
    const botUserId = await this.getBotUserId();

    // Convert to Slack timestamp format (Unix seconds with microseconds)
    const oldest = (sentTimestamp.getTime() / 1000).toFixed(6);

    const result = await this.client.conversations.history({
      channel: this.channelId,
      oldest,
      limit: 10,
    });

    if (!result.messages) return null;

    // Find the most recent message NOT from the bot
    const userMessages = result.messages.filter(
      (m) => m.user !== botUserId && !m.bot_id
    );

    if (userMessages.length > 0) {
      return userMessages[0].text ?? null;
    }
    return null;
  }
}
