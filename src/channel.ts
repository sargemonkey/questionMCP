export interface Channel {
  readonly name: string;

  /** Send a question to the user. Returns a timestamp for polling. */
  sendQuestion(questionId: string, text: string): Promise<Date>;

  /** Poll for a reply received after sentTimestamp. Returns reply text or null. */
  pollForReply(questionId: string, sentTimestamp: Date): Promise<string | null>;
}

export class ChannelRouter {
  private channels = new Map<string, Channel>();
  private defaultChannel: string;

  constructor(defaultChannel: string) {
    this.defaultChannel = defaultChannel;
  }

  register(channel: Channel): void {
    this.channels.set(channel.name, channel);
  }

  getChannel(name?: string): Channel {
    const channelName = name ?? this.defaultChannel;
    const channel = this.channels.get(channelName);
    if (!channel) {
      const available = Array.from(this.channels.keys()).join(", ");
      throw new Error(
        `Channel "${channelName}" not found. Available: ${available}`
      );
    }
    return channel;
  }
}
