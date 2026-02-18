import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_THROTTLE, type ThrottleConfig } from "./throttle.js";
import { DEFAULT_WORKING_HOURS, type WorkingHoursConfig } from "./working-hours.js";

export interface TwilioChannelConfig {
  accountSid: string;
  authToken: string;
  from: string;
  to: string;
}

export interface SlackChannelConfig {
  botToken: string;
  channelId: string;
  appToken?: string;
}

export interface ChannelsConfig {
  whatsapp?: TwilioChannelConfig;
  sms?: TwilioChannelConfig;
  slack?: SlackChannelConfig;
}

export interface Config {
  defaultChannel: "whatsapp" | "sms" | "slack" | "console";
  timeoutSeconds: number;
  pollIntervalSeconds: number;
  throttle: ThrottleConfig;
  workingHours: WorkingHoursConfig;
  channels: ChannelsConfig;
}

export function getConfigPath(): string {
  return (
    process.env.QUESTION_MCP_CONFIG ??
    join(process.cwd(), "config.json")
  );
}

export function configExists(configPath?: string): boolean {
  return existsSync(configPath ?? getConfigPath());
}

export function loadConfig(configPath?: string): Config {
  const resolvedPath = configPath ?? getConfigPath();

  let raw: string;
  try {
    raw = readFileSync(resolvedPath, "utf-8");
  } catch {
    throw new Error(`Config file not found: ${resolvedPath}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Invalid JSON in config file: ${resolvedPath}`);
  }

  const config = parsed as Record<string, unknown>;

  if (
    !config.defaultChannel ||
    !["whatsapp", "sms", "slack", "console"].includes(config.defaultChannel as string)
  ) {
    throw new Error(
      `Invalid or missing "defaultChannel": must be "whatsapp", "sms", "slack", or "console"`
    );
  }

  if (
    typeof config.timeoutSeconds !== "number" ||
    config.timeoutSeconds <= 0
  ) {
    throw new Error(`Invalid or missing "timeoutSeconds": must be a positive number`);
  }

  if (
    typeof config.pollIntervalSeconds !== "number" ||
    config.pollIntervalSeconds <= 0
  ) {
    throw new Error(
      `Invalid or missing "pollIntervalSeconds": must be a positive number`
    );
  }

  if (!config.channels || typeof config.channels !== "object") {
    throw new Error(`Missing or invalid "channels" object`);
  }

  const channels = config.channels as Record<string, unknown>;
  const defaultCh = config.defaultChannel as string;

  if (!channels[defaultCh] && defaultCh !== "console") {
    throw new Error(
      `Default channel "${defaultCh}" is not configured in "channels"`
    );
  }

  const result = config as unknown as Config;
  result.throttle = { ...DEFAULT_THROTTLE, ...(result.throttle ?? {}) };
  result.workingHours = { ...DEFAULT_WORKING_HOURS, ...(result.workingHours ?? {}) };
  return result;
}

export function saveConfig(config: Config, configPath?: string): void {
  const resolvedPath = configPath ?? getConfigPath();
  writeFileSync(resolvedPath, JSON.stringify(config, null, 2) + "\n", {
    encoding: "utf-8",
    mode: 0o600,
  });
}

export function loadOrCreateConfig(configPath?: string): Config {
  const resolvedPath = configPath ?? getConfigPath();
  if (existsSync(resolvedPath)) {
    return loadConfig(resolvedPath);
  }
  return {
    defaultChannel: "console",
    timeoutSeconds: 300,
    pollIntervalSeconds: 5,
    throttle: { ...DEFAULT_THROTTLE },
    workingHours: { ...DEFAULT_WORKING_HOURS },
    channels: {},
  };
}
