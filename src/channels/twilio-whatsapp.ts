import Twilio from "twilio";
import type { Channel } from "../channel.js";
import type { TwilioChannelConfig } from "../config.js";

export class TwilioWhatsAppChannel implements Channel {
  readonly name = "whatsapp";
  private client: ReturnType<typeof Twilio>;
  private from: string;
  private to: string;

  constructor(config: TwilioChannelConfig) {
    this.client = Twilio(config.accountSid, config.authToken);
    this.from = config.from;
    this.to = config.to;
  }

  async sendQuestion(questionId: string, text: string): Promise<Date> {
    const body = `[Q-${questionId}] ${text}`;
    // Capture timestamp before sending to avoid missing fast replies
    const sentTimestamp = new Date(Date.now() - 2000);
    await this.client.messages.create({
      body,
      from: this.from,
      to: this.to,
    });
    return sentTimestamp;
  }

  async pollForReply(
    _questionId: string,
    sentTimestamp: Date
  ): Promise<string | null> {
    const messages = await this.client.messages.list({
      to: this.from, // inbound messages are sent TO our number
      dateSentAfter: sentTimestamp,
      limit: 5,
    });

    // Find the most recent inbound message
    const inbound = messages
      .filter((m) => m.direction === "inbound")
      .sort(
        (a, b) =>
          new Date(b.dateSent).getTime() - new Date(a.dateSent).getTime()
      );

    if (inbound.length > 0) {
      return inbound[0].body;
    }
    return null;
  }
}
