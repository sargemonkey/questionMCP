#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { ChannelRouter } from "./channel.js";
import {
  loadOrCreateConfig,
  saveConfig,
  getConfigPath,
  type Config,
  type ChannelsConfig,
} from "./config.js";
import { TwilioWhatsAppChannel } from "./channels/twilio-whatsapp.js";
import { TwilioSMSChannel } from "./channels/twilio-sms.js";
import { SlackChannel } from "./channels/slack.js";
import { ConsoleChannel, ConsoleChannelFallback } from "./channels/console.js";
import { pollForReply } from "./poller.js";
import { Throttle } from "./throttle.js";
import { checkWorkingHours } from "./working-hours.js";

function buildRouter(config: Config): ChannelRouter {
  const router = new ChannelRouter(config.defaultChannel);
  router.register(new ConsoleChannel());
  if (config.channels.whatsapp) {
    router.register(new TwilioWhatsAppChannel(config.channels.whatsapp));
  }
  if (config.channels.sms) {
    router.register(new TwilioSMSChannel(config.channels.sms));
  }
  if (config.channels.slack) {
    router.register(new SlackChannel(config.channels.slack));
  }
  return router;
}

function main() {
  let config = loadOrCreateConfig();
  let router = buildRouter(config);
  let throttle = new Throttle(config.throttle);

  const server = new McpServer({
    name: "question-mcp",
    version: "1.0.0",
  });

  // --- Setup Prompt ---
  server.prompt(
    "setup-guide",
    "Interactive guide to configure QuestionMCP channels (WhatsApp, SMS, Slack)",
    { channel: z.string().optional().describe("Which channel to set up: whatsapp, sms, or slack. Omit for the full guide.") },
    ({ channel }) => {
      let guide = "";

      if (!channel || channel === "whatsapp") {
        guide += `## WhatsApp Setup (via Twilio)

1. **Sign up for Twilio** at https://www.twilio.com/try-twilio (free trial available).
2. Go to the **Twilio Console** → Messaging → Try it out → Send a WhatsApp message.
3. Follow the instructions to join the **Twilio WhatsApp Sandbox** (send a code from your phone).
4. Note these values from your Twilio Console:
   - **Account SID** (starts with "AC")
   - **Auth Token**
   - **Sandbox WhatsApp number** (e.g., whatsapp:+14155238886)
5. Use the \`configure_channel\` tool to save your credentials:
   - channel: "whatsapp"
   - accountSid: your Account SID
   - authToken: your Auth Token
   - from: the sandbox number (e.g., "whatsapp:+14155238886")
   - to: your WhatsApp number (e.g., "whatsapp:+1XXXXXXXXXX")
6. Use the \`test_connection\` tool to verify it works.

`;
      }

      if (!channel || channel === "sms") {
        guide += `## SMS Setup (via Twilio)

1. **Sign up for Twilio** at https://www.twilio.com/try-twilio (if not already done).
2. In the Twilio Console, go to **Phone Numbers** → Buy a number (or use your trial number).
3. Note these values:
   - **Account SID** (starts with "AC")
   - **Auth Token**
   - **Twilio phone number**
4. Use the \`configure_channel\` tool:
   - channel: "sms"
   - accountSid: your Account SID
   - authToken: your Auth Token
   - from: your Twilio number (e.g., "+14155238886")
   - to: your personal phone number (e.g., "+1XXXXXXXXXX")
5. Use the \`test_connection\` tool to verify it works.

`;
      }

      if (!channel || channel === "slack") {
        guide += `## Slack Setup

1. Go to https://api.slack.com/apps and click **Create New App** → From Scratch.
2. Name it (e.g., "QuestionMCP") and select your workspace.
3. Go to **OAuth & Permissions** and add these **Bot Token Scopes**:
   - \`chat:write\` — to send messages
   - \`channels:history\` — to read channel messages (or \`groups:history\` for private channels, \`im:history\` for DMs)
4. Click **Install to Workspace** and authorize the app.
5. Copy the **Bot User OAuth Token** (starts with "xoxb-").
6. Invite the bot to your channel: In Slack, type \`/invite @YourBotName\` in the channel.
7. Get the **Channel ID**: right-click the channel name → View channel details → copy the ID at the bottom.
8. Use the \`configure_channel\` tool:
   - channel: "slack"
   - botToken: the xoxb- token
   - channelId: the channel ID
9. Use the \`test_connection\` tool to verify it works.

`;
      }

      guide += `## General Settings

- **defaultChannel**: Set to "whatsapp", "sms", or "slack" — this is the channel used when none is specified.
- **timeoutSeconds**: How long to wait for a reply (default: 300 = 5 minutes).
- **pollIntervalSeconds**: How often to check for replies (default: 5 seconds).

Config file location: \`${getConfigPath()}\`
`;

      return {
        messages: [{ role: "user", content: { type: "text", text: guide } }],
      };
    }
  );

  // --- Configure Channel Tool ---
  server.tool(
    "configure_channel",
    "Configure a messaging channel for QuestionMCP. Saves credentials to config.json. Use the setup-guide prompt first to learn what credentials are needed.",
    {
      channel: z.enum(["whatsapp", "sms", "slack"]).describe("The channel to configure"),
      setAsDefault: z.boolean().optional().describe("Set this channel as the default (defaults to true if no default is configured yet)"),
      // Twilio fields
      accountSid: z.string().optional().describe("Twilio Account SID (for whatsapp/sms)"),
      authToken: z.string().optional().describe("Twilio Auth Token (for whatsapp/sms)"),
      from: z.string().optional().describe("Twilio sender number (for whatsapp/sms, e.g. 'whatsapp:+14155238886' or '+14155238886')"),
      to: z.string().optional().describe("Recipient number (for whatsapp/sms, e.g. 'whatsapp:+1XXXXXXXXXX' or '+1XXXXXXXXXX')"),
      // Slack fields
      botToken: z.string().optional().describe("Slack Bot User OAuth Token (for slack, starts with 'xoxb-')"),
      channelId: z.string().optional().describe("Slack channel or DM ID (for slack)"),
    },
    async ({ channel, setAsDefault, accountSid, authToken, from, to, botToken, channelId }) => {
      try {
        config = loadOrCreateConfig();

        if (channel === "whatsapp" || channel === "sms") {
          if (!accountSid || !authToken || !from || !to) {
            return {
              content: [{ type: "text" as const, text: `Missing required fields for ${channel}. Need: accountSid, authToken, from, to.` }],
              isError: true,
            };
          }
          config.channels[channel] = { accountSid, authToken, from, to };
        } else if (channel === "slack") {
          if (!botToken || !channelId) {
            return {
              content: [{ type: "text" as const, text: `Missing required fields for slack. Need: botToken, channelId.` }],
              isError: true,
            };
          }
          config.channels.slack = { botToken, channelId };
        }

        const currentDefault = config.defaultChannel;
        const hasCurrentDefault = currentDefault !== "console" && config.channels[currentDefault as keyof ChannelsConfig];
        const shouldSetDefault = setAsDefault ?? !hasCurrentDefault;
        if (shouldSetDefault) {
          config.defaultChannel = channel;
        }

        saveConfig(config);
        router = buildRouter(config);
        throttle = new Throttle(config.throttle);

        return {
          content: [{
            type: "text" as const,
            text: `✅ ${channel} channel configured successfully.${shouldSetDefault ? ` Set as default channel.` : ""}\nConfig saved to: ${getConfigPath()}\n\nUse the test_connection tool to verify it works.`,
          }],
        };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text" as const, text: `Error configuring channel: ${msg}` }],
          isError: true,
        };
      }
    }
  );

  // --- Test Connection Tool ---
  server.tool(
    "test_connection",
    "Send a test message on a configured channel and wait for a reply to verify the round-trip works.",
    {
      channel: z.enum(["whatsapp", "sms", "slack", "console"]).optional().describe("Channel to test. Uses default if not specified."),
    },
    async ({ channel }) => {
      try {
        const hoursError = checkWorkingHours(config.workingHours);
        if (hoursError) {
          return {
            content: [{ type: "text" as const, text: `🕐 ${hoursError}` }],
            isError: true,
          };
        }

        const throttleError = throttle.check();
        if (throttleError) {
          return {
            content: [{ type: "text" as const, text: `⛔ ${throttleError}` }],
            isError: true,
          };
        }

        const selectedChannel = router.getChannel(channel);
        const testId = randomUUID().slice(0, 8);
        const testMessage = `This is a test message from QuestionMCP. Please reply to confirm. (Test ID: ${testId})`;

        throttle.record();
        const sentTimestamp = await selectedChannel.sendQuestion(testId, testMessage);

        const reply = await pollForReply(selectedChannel, testId, sentTimestamp, {
          timeoutMs: 60_000, // 1 minute timeout for test
          pollIntervalMs: 3_000,
        });

        const timedOut = reply.startsWith("[No response");
        return {
          content: [{
            type: "text" as const,
            text: timedOut
              ? `⚠️ Test message sent on ${selectedChannel.name}, but no reply received within 60 seconds. Check that:\n- The message was delivered to your device\n- You replied to the message\n- The credentials and phone numbers are correct`
              : `✅ Round-trip test successful on ${selectedChannel.name}!\nSent test message and received reply: "${reply}"`,
          }],
        };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text" as const, text: `❌ Test failed on ${channel ?? "default"} channel: ${msg}` }],
          isError: true,
        };
      }
    }
  );

  // --- Ask User Remote Tool ---
  server.tool(
    "ask_user_remote",
    "Send a question to the user via a messaging channel (WhatsApp, SMS, or Slack) and wait for their reply. ONLY use this when the user is away from the console (e.g., they said they are stepping away, or you are running a long autonomous task). If the user is actively chatting with you, use your built-in ask_user tool instead.",
    {
      question: z.string().max(1600).describe("The question to ask the user"),
      channel: z
        .enum(["whatsapp", "sms", "slack", "console"])
        .optional()
        .describe(
          "Override the default messaging channel. If not provided, uses the configured default."
        ),
    },
    async ({ question, channel }) => {
      try {
        const selectedChannel = router.getChannel(channel);
        const questionId = randomUUID().slice(0, 8);

        // Skip safeguards for console fallback
        if (selectedChannel.name !== "console") {
          const hoursError = checkWorkingHours(config.workingHours);
          if (hoursError) {
            return {
              content: [{ type: "text" as const, text: `🕐 ${hoursError}` }],
              isError: true,
            };
          }
          const throttleError = throttle.check();
          if (throttleError) {
            return {
              content: [{ type: "text" as const, text: `⛔ ${throttleError}` }],
              isError: true,
            };
          }
          throttle.record();
        }

        // Log to terminal (stderr) so user sees it if they return to console
        if (selectedChannel.name !== "console") {
          process.stderr.write(`\n📨 [QuestionMCP → ${selectedChannel.name}] ${question}\n`);
        }

        const sentTimestamp = await selectedChannel.sendQuestion(
          questionId,
          question
        );

        const reply = await pollForReply(selectedChannel, questionId, sentTimestamp, {
          timeoutMs: config.timeoutSeconds * 1000,
          pollIntervalMs: config.pollIntervalSeconds * 1000,
        });

        if (selectedChannel.name !== "console") {
          process.stderr.write(`📩 [QuestionMCP ← ${selectedChannel.name}] ${reply}\n\n`);
        }

        return {
          content: [{ type: "text" as const, text: reply }],
        };
      } catch (error) {
        if (error instanceof ConsoleChannelFallback) {
          return {
            content: [{ type: "text" as const, text: error.message }],
            isError: true,
          };
        }
        const message =
          error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text" as const, text: `Error sending question: ${message}` }],
          isError: true,
        };
      }
    }
  );

  const transport = new StdioServerTransport();
  server.connect(transport).catch((err) => {
    console.error("Failed to start MCP server:", err);
    process.exit(1);
  });
}

main();
