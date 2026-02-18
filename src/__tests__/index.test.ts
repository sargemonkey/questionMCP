import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, loadOrCreateConfig, saveConfig, type Config } from "../config.js";
import { ChannelRouter, type Channel } from "../channel.js";
import { pollForReply } from "../poller.js";
import { Throttle } from "../throttle.js";
import { checkWorkingHours, type WorkingHoursConfig } from "../working-hours.js";
import { ConsoleChannel, ConsoleChannelFallback } from "../channels/console.js";
import { writeFileSync, mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// --- Config Loader Tests ---

describe("loadConfig", () => {
  let tempDir: string;

  function writeConfig(data: object): string {
    tempDir = mkdtempSync(join(tmpdir(), "qmcp-test-"));
    const configPath = join(tempDir, "config.json");
    writeFileSync(configPath, JSON.stringify(data));
    return configPath;
  }

  function cleanup() {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  }

  it("should load a valid config", () => {
    const path = writeConfig({
      defaultChannel: "sms",
      timeoutSeconds: 60,
      pollIntervalSeconds: 3,
      channels: {
        sms: {
          accountSid: "AC123",
          authToken: "token",
          from: "+1111",
          to: "+2222",
        },
      },
    });
    try {
      const config = loadConfig(path);
      assert.equal(config.defaultChannel, "sms");
      assert.equal(config.timeoutSeconds, 60);
      assert.equal(config.pollIntervalSeconds, 3);
    } finally {
      cleanup();
    }
  });

  it("should throw on missing file", () => {
    assert.throws(() => loadConfig("/nonexistent/config.json"), /not found/);
  });

  it("should throw on invalid defaultChannel", () => {
    const path = writeConfig({
      defaultChannel: "telegram",
      timeoutSeconds: 60,
      pollIntervalSeconds: 3,
      channels: {},
    });
    try {
      assert.throws(() => loadConfig(path), /defaultChannel/);
    } finally {
      cleanup();
    }
  });

  it("should throw when default channel not configured", () => {
    const path = writeConfig({
      defaultChannel: "slack",
      timeoutSeconds: 60,
      pollIntervalSeconds: 3,
      channels: {
        sms: {
          accountSid: "AC123",
          authToken: "token",
          from: "+1111",
          to: "+2222",
        },
      },
    });
    try {
      assert.throws(() => loadConfig(path), /not configured/);
    } finally {
      cleanup();
    }
  });

  it("should throw on invalid JSON", () => {
    tempDir = mkdtempSync(join(tmpdir(), "qmcp-test-"));
    const configPath = join(tempDir, "config.json");
    writeFileSync(configPath, "not json{{{");
    try {
      assert.throws(() => loadConfig(configPath), /Invalid JSON/);
    } finally {
      cleanup();
    }
  });

  it("should throw on missing timeoutSeconds", () => {
    const path = writeConfig({
      defaultChannel: "sms",
      pollIntervalSeconds: 3,
      channels: { sms: { accountSid: "AC", authToken: "t", from: "+1", to: "+2" } },
    });
    try {
      assert.throws(() => loadConfig(path), /timeoutSeconds/);
    } finally {
      cleanup();
    }
  });

  it("should throw on missing pollIntervalSeconds", () => {
    const path = writeConfig({
      defaultChannel: "sms",
      timeoutSeconds: 60,
      channels: { sms: { accountSid: "AC", authToken: "t", from: "+1", to: "+2" } },
    });
    try {
      assert.throws(() => loadConfig(path), /pollIntervalSeconds/);
    } finally {
      cleanup();
    }
  });

  it("should throw on missing channels object", () => {
    const path = writeConfig({
      defaultChannel: "sms",
      timeoutSeconds: 60,
      pollIntervalSeconds: 3,
    });
    try {
      assert.throws(() => loadConfig(path), /channels/);
    } finally {
      cleanup();
    }
  });

  it("should allow console as defaultChannel without channel config", () => {
    const path = writeConfig({
      defaultChannel: "console",
      timeoutSeconds: 60,
      pollIntervalSeconds: 3,
      channels: {},
    });
    try {
      const config = loadConfig(path);
      assert.equal(config.defaultChannel, "console");
    } finally {
      cleanup();
    }
  });

  it("should merge default throttle when not provided", () => {
    const path = writeConfig({
      defaultChannel: "sms",
      timeoutSeconds: 60,
      pollIntervalSeconds: 3,
      channels: { sms: { accountSid: "AC", authToken: "t", from: "+1", to: "+2" } },
    });
    try {
      const config = loadConfig(path);
      assert.equal(config.throttle.maxPerHour, 100);
      assert.equal(config.throttle.maxPerDay, 500);
    } finally {
      cleanup();
    }
  });

  it("should merge default workingHours when not provided", () => {
    const path = writeConfig({
      defaultChannel: "sms",
      timeoutSeconds: 60,
      pollIntervalSeconds: 3,
      channels: { sms: { accountSid: "AC", authToken: "t", from: "+1", to: "+2" } },
    });
    try {
      const config = loadConfig(path);
      assert.equal(config.workingHours.enabled, false);
      assert.equal(config.workingHours.startHour, 9);
    } finally {
      cleanup();
    }
  });

  it("should allow overriding throttle values", () => {
    const path = writeConfig({
      defaultChannel: "sms",
      timeoutSeconds: 60,
      pollIntervalSeconds: 3,
      throttle: { maxPerHour: 5, maxPerDay: 20 },
      channels: { sms: { accountSid: "AC", authToken: "t", from: "+1", to: "+2" } },
    });
    try {
      const config = loadConfig(path);
      assert.equal(config.throttle.maxPerHour, 5);
      assert.equal(config.throttle.maxPerDay, 20);
    } finally {
      cleanup();
    }
  });
});

// --- ChannelRouter Tests ---

describe("ChannelRouter", () => {
  function makeChannel(name: string): Channel {
    return {
      name,
      sendQuestion: mock.fn(async () => new Date()),
      pollForReply: mock.fn(async () => null),
    };
  }

  it("should return the default channel", () => {
    const router = new ChannelRouter("sms");
    const sms = makeChannel("sms");
    router.register(sms);
    assert.equal(router.getChannel(), sms);
  });

  it("should return an overridden channel", () => {
    const router = new ChannelRouter("sms");
    const sms = makeChannel("sms");
    const slack = makeChannel("slack");
    router.register(sms);
    router.register(slack);
    assert.equal(router.getChannel("slack"), slack);
  });

  it("should throw on unknown channel", () => {
    const router = new ChannelRouter("sms");
    router.register(makeChannel("sms"));
    assert.throws(() => router.getChannel("telegram"), /not found/);
  });
});

// --- Poller Tests ---

describe("pollForReply", () => {
  it("should return reply on first poll", async () => {
    const channel: Channel = {
      name: "test",
      sendQuestion: mock.fn(async () => new Date()),
      pollForReply: mock.fn(async () => "yes, do it"),
    };

    const result = await pollForReply(channel, "q1", new Date(), {
      timeoutMs: 5000,
      pollIntervalMs: 100,
    });
    assert.equal(result, "yes, do it");
  });

  it("should poll multiple times until reply", async () => {
    let callCount = 0;
    const channel: Channel = {
      name: "test",
      sendQuestion: mock.fn(async () => new Date()),
      pollForReply: mock.fn(async () => {
        callCount++;
        return callCount >= 3 ? "got it" : null;
      }),
    };

    const result = await pollForReply(channel, "q1", new Date(), {
      timeoutMs: 5000,
      pollIntervalMs: 50,
    });
    assert.equal(result, "got it");
    assert.ok(callCount >= 3);
  });

  it("should return timeout message when no reply", async () => {
    const channel: Channel = {
      name: "test",
      sendQuestion: mock.fn(async () => new Date()),
      pollForReply: mock.fn(async () => null),
    };

    const result = await pollForReply(channel, "q1", new Date(), {
      timeoutMs: 200,
      pollIntervalMs: 50,
    });
    assert.match(result, /No response received/);
  });
});

// --- Throttle Tests ---

describe("Throttle", () => {
  it("should allow messages under the limit", () => {
    const throttle = new Throttle({ maxPerHour: 3, maxPerDay: 10 });
    assert.equal(throttle.check(), null);
    throttle.record();
    assert.equal(throttle.check(), null);
    throttle.record();
    assert.equal(throttle.check(), null);
  });

  it("should block when hourly limit is reached", () => {
    const throttle = new Throttle({ maxPerHour: 2, maxPerDay: 100 });
    throttle.record();
    throttle.record();
    const result = throttle.check();
    assert.ok(result !== null);
    assert.match(result!, /2 messages per hour/);
  });

  it("should block when daily limit is reached", () => {
    const throttle = new Throttle({ maxPerHour: 100, maxPerDay: 3 });
    throttle.record();
    throttle.record();
    throttle.record();
    const result = throttle.check();
    assert.ok(result !== null);
    assert.match(result!, /3 messages per day/);
  });

  it("should allow unlimited when set to 0", () => {
    const throttle = new Throttle({ maxPerHour: 0, maxPerDay: 0 });
    for (let i = 0; i < 100; i++) {
      throttle.record();
    }
    assert.equal(throttle.check(), null);
  });

  it("should report correct stats", () => {
    const throttle = new Throttle({ maxPerHour: 10, maxPerDay: 50 });
    throttle.record();
    throttle.record();
    const stats = throttle.stats();
    assert.equal(stats.lastHour, 2);
    assert.equal(stats.lastDay, 2);
    assert.equal(stats.limits.maxPerHour, 10);
    assert.equal(stats.limits.maxPerDay, 50);
  });
});

// --- Working Hours Tests ---

describe("checkWorkingHours", () => {
  const baseConfig: WorkingHoursConfig = {
    enabled: true,
    startHour: 9,
    endHour: 18,
    workDays: [1, 2, 3, 4, 5],
  };

  it("should allow when disabled", () => {
    const result = checkWorkingHours({ ...baseConfig, enabled: false }, new Date("2026-02-15T03:00:00")); // Sunday 3am
    assert.equal(result, null);
  });

  it("should allow during working hours on a work day", () => {
    // 2026-02-17 is a Tuesday
    const tuesday10am = new Date(2026, 1, 17, 10, 0, 0);
    assert.equal(checkWorkingHours(baseConfig, tuesday10am), null);
  });

  it("should block before start hour", () => {
    const tuesday7am = new Date(2026, 1, 17, 7, 0, 0);
    const result = checkWorkingHours(baseConfig, tuesday7am);
    assert.ok(result !== null);
    assert.match(result!, /Outside working hours/);
  });

  it("should block after end hour", () => {
    const tuesday20pm = new Date(2026, 1, 17, 20, 0, 0);
    const result = checkWorkingHours(baseConfig, tuesday20pm);
    assert.ok(result !== null);
    assert.match(result!, /Outside working hours/);
  });

  it("should block on non-work days", () => {
    // 2026-02-15 is a Sunday
    const sunday12pm = new Date(2026, 1, 15, 12, 0, 0);
    const result = checkWorkingHours(baseConfig, sunday12pm);
    assert.ok(result !== null);
    assert.match(result!, /Sunday/);
  });

  it("should handle overnight ranges (e.g., night shift 22-6)", () => {
    const nightConfig: WorkingHoursConfig = {
      enabled: true,
      startHour: 22,
      endHour: 6,
      workDays: [1, 2, 3, 4, 5],
    };
    // Tuesday 23:00 — should be allowed (within 22–6)
    const tuesday23 = new Date(2026, 1, 17, 23, 0, 0);
    assert.equal(checkWorkingHours(nightConfig, tuesday23), null);

    // Tuesday 10:00 — should be blocked (outside 22–6)
    const tuesday10 = new Date(2026, 1, 17, 10, 0, 0);
    const result = checkWorkingHours(nightConfig, tuesday10);
    assert.ok(result !== null);
    assert.match(result!, /Outside working hours/);
  });

  it("should allow all hours when startHour equals endHour", () => {
    const allDayConfig: WorkingHoursConfig = {
      enabled: true,
      startHour: 0,
      endHour: 0,
      workDays: [1, 2, 3, 4, 5],
    };
    const tuesday3am = new Date(2026, 1, 17, 3, 0, 0);
    assert.equal(checkWorkingHours(allDayConfig, tuesday3am), null);
  });

  it("should allow at exact start hour boundary", () => {
    const tuesday9am = new Date(2026, 1, 17, 9, 0, 0);
    assert.equal(checkWorkingHours(baseConfig, tuesday9am), null);
  });

  it("should block at exact end hour boundary", () => {
    const tuesday18 = new Date(2026, 1, 17, 18, 0, 0);
    const result = checkWorkingHours(baseConfig, tuesday18);
    assert.ok(result !== null);
    assert.match(result!, /Outside working hours/);
  });
});

// --- saveConfig Tests ---

describe("saveConfig", () => {
  let tempDir: string;

  function cleanup() {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  }

  it("should write a valid JSON config file", () => {
    tempDir = mkdtempSync(join(tmpdir(), "qmcp-test-"));
    const configPath = join(tempDir, "config.json");
    const config: Config = {
      defaultChannel: "sms",
      timeoutSeconds: 60,
      pollIntervalSeconds: 3,
      throttle: { maxPerHour: 10, maxPerDay: 50 },
      workingHours: { enabled: false, startHour: 9, endHour: 18, workDays: [1,2,3,4,5] },
      channels: { sms: { accountSid: "AC123", authToken: "token", from: "+1", to: "+2" } },
    };
    try {
      saveConfig(config, configPath);
      assert.ok(existsSync(configPath));
      const written = JSON.parse(readFileSync(configPath, "utf-8"));
      assert.equal(written.defaultChannel, "sms");
      assert.equal(written.channels.sms.accountSid, "AC123");
    } finally {
      cleanup();
    }
  });
});

// --- loadOrCreateConfig Tests ---

describe("loadOrCreateConfig", () => {
  let tempDir: string;

  function cleanup() {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  }

  it("should return defaults when config file does not exist", () => {
    tempDir = mkdtempSync(join(tmpdir(), "qmcp-test-"));
    const configPath = join(tempDir, "nonexistent.json");
    try {
      const config = loadOrCreateConfig(configPath);
      assert.equal(config.defaultChannel, "console");
      assert.equal(config.timeoutSeconds, 300);
      assert.equal(config.pollIntervalSeconds, 5);
      assert.deepEqual(config.channels, {});
    } finally {
      cleanup();
    }
  });

  it("should load existing config file", () => {
    tempDir = mkdtempSync(join(tmpdir(), "qmcp-test-"));
    const configPath = join(tempDir, "config.json");
    writeFileSync(configPath, JSON.stringify({
      defaultChannel: "slack",
      timeoutSeconds: 120,
      pollIntervalSeconds: 10,
      channels: { slack: { botToken: "xoxb-test", channelId: "C123" } },
    }));
    try {
      const config = loadOrCreateConfig(configPath);
      assert.equal(config.defaultChannel, "slack");
      assert.equal(config.timeoutSeconds, 120);
    } finally {
      cleanup();
    }
  });
});

// --- ConsoleChannel Tests ---

describe("ConsoleChannel", () => {
  it("should throw ConsoleChannelFallback on sendQuestion", async () => {
    const channel = new ConsoleChannel();
    assert.equal(channel.name, "console");
    await assert.rejects(
      () => channel.sendQuestion("q1", "test?"),
      (err: Error) => err instanceof ConsoleChannelFallback
    );
  });

  it("should throw ConsoleChannelFallback on pollForReply", async () => {
    const channel = new ConsoleChannel();
    await assert.rejects(
      () => channel.pollForReply("q1", new Date()),
      (err: Error) => err instanceof ConsoleChannelFallback
    );
  });

  it("ConsoleChannelFallback should have helpful message", () => {
    const err = new ConsoleChannelFallback();
    assert.match(err.message, /built-in ask_user/);
  });
});

// --- ChannelRouter edge cases ---

describe("ChannelRouter (edge cases)", () => {
  it("should list available channels in error message", () => {
    const router = new ChannelRouter("sms");
    router.register({ name: "sms", sendQuestion: mock.fn(async () => new Date()), pollForReply: mock.fn(async () => null) });
    router.register({ name: "slack", sendQuestion: mock.fn(async () => new Date()), pollForReply: mock.fn(async () => null) });
    try {
      router.getChannel("whatsapp");
      assert.fail("should have thrown");
    } catch (err) {
      assert.match((err as Error).message, /sms/);
      assert.match((err as Error).message, /slack/);
    }
  });

  it("should allow overwriting a registered channel", () => {
    const router = new ChannelRouter("sms");
    const sms1 = { name: "sms", sendQuestion: mock.fn(async () => new Date()), pollForReply: mock.fn(async () => null) };
    const sms2 = { name: "sms", sendQuestion: mock.fn(async () => new Date()), pollForReply: mock.fn(async () => "new") };
    router.register(sms1);
    router.register(sms2);
    assert.equal(router.getChannel("sms"), sms2);
  });
});
