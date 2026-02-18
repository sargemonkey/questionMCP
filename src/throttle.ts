export interface ThrottleConfig {
  /** Max outbound messages per hour (across all channels). 0 = unlimited. */
  maxPerHour: number;
  /** Max outbound messages per day (across all channels). 0 = unlimited. */
  maxPerDay: number;
}

export const DEFAULT_THROTTLE: ThrottleConfig = {
  maxPerHour: 100,
  maxPerDay: 500,
};

export class Throttle {
  private timestamps: number[] = [];
  private config: ThrottleConfig;

  constructor(config: ThrottleConfig) {
    this.config = config;
  }

  /** Check if a message can be sent. Returns null if allowed, or an error string if throttled. */
  check(): string | null {
    const now = Date.now();
    this.prune(now);

    if (this.config.maxPerHour > 0) {
      const oneHourAgo = now - 60 * 60 * 1000;
      const countLastHour = this.timestamps.filter((t) => t > oneHourAgo).length;
      if (countLastHour >= this.config.maxPerHour) {
        return `Throttle limit reached: ${this.config.maxPerHour} messages per hour. Adjust "throttle.maxPerHour" in config to change this limit.`;
      }
    }

    if (this.config.maxPerDay > 0) {
      const oneDayAgo = now - 24 * 60 * 60 * 1000;
      const countLastDay = this.timestamps.filter((t) => t > oneDayAgo).length;
      if (countLastDay >= this.config.maxPerDay) {
        return `Throttle limit reached: ${this.config.maxPerDay} messages per day. Adjust "throttle.maxPerDay" in config to change this limit.`;
      }
    }

    return null;
  }

  /** Record that a message was sent. */
  record(): void {
    this.timestamps.push(Date.now());
  }

  /** Get current usage stats. */
  stats(): { lastHour: number; lastDay: number; limits: ThrottleConfig } {
    const now = Date.now();
    this.prune(now);
    const oneHourAgo = now - 60 * 60 * 1000;
    const oneDayAgo = now - 24 * 60 * 60 * 1000;
    return {
      lastHour: this.timestamps.filter((t) => t > oneHourAgo).length,
      lastDay: this.timestamps.filter((t) => t > oneDayAgo).length,
      limits: this.config,
    };
  }

  /** Remove timestamps older than 24 hours. */
  private prune(now: number): void {
    const oneDayAgo = now - 24 * 60 * 60 * 1000;
    this.timestamps = this.timestamps.filter((t) => t > oneDayAgo);
  }
}
