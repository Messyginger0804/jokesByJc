import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createChrome } from "./chrome-mock.js";
import { todayString } from "../../storage-keys.js";

let chrome;

async function load(options) {
  vi.resetModules();
  chrome = createChrome(options);
  vi.stubGlobal("chrome", chrome);
  return import("../../background.js");
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

describe("listener registration", () => {
  it("registers install, startup and alarm listeners synchronously at load", async () => {
    await load();
    expect(chrome.runtime.onInstalled.addListener).toHaveBeenCalledTimes(1);
    expect(chrome.runtime.onStartup.addListener).toHaveBeenCalledTimes(1);
    expect(chrome.alarms.onAlarm.addListener).toHaveBeenCalledTimes(1);
    expect(chrome.storage.onChanged.addListener).toHaveBeenCalledTimes(1);
  });
});

const ON = { dailyPopupEnabled: true };

describe("isDailyPopupEnabled", () => {
  it.each([
    [{}, false],
    [{ dailyPopupEnabled: false }, false],
    [{ dailyPopupEnabled: "yes" }, false],
    [{ dailyPopupEnabled: true }, true]
  ])("reads %j as %s", async (store, expected) => {
    const bg = await load({ store });
    expect(await bg.isDailyPopupEnabled()).toBe(expected);
  });
});

describe("syncDailyAlarm", () => {
  it("schedules the alarm when enabled", async () => {
    const bg = await load({ store: ON });
    await bg.syncDailyAlarm();
    expect(chrome.alarms.map.has("dailyPopup")).toBe(true);
  });

  it("clears both alarms when disabled", async () => {
    const bg = await load({ alarms: { dailyPopup: { periodInMinutes: 60 }, dailyPopupStartup: {} } });
    await bg.syncDailyAlarm();
    expect(chrome.alarms.map.size).toBe(0);
  });
});

describe("storage.onChanged", () => {
  it("schedules the alarm when the setting is turned on", async () => {
    await load({ store: ON });
    await chrome.storage.onChanged.dispatch({ dailyPopupEnabled: { newValue: true } }, "local");
    await flush();
    expect(chrome.alarms.map.has("dailyPopup")).toBe(true);
  });

  it("clears the alarm when the setting is turned off", async () => {
    await load({ alarms: { dailyPopup: { periodInMinutes: 60 } } });
    await chrome.storage.onChanged.dispatch({ dailyPopupEnabled: { newValue: false } }, "local");
    await flush();
    expect(chrome.alarms.map.has("dailyPopup")).toBe(false);
  });

  it("ignores other keys and other storage areas", async () => {
    await load({ store: ON });
    await chrome.storage.onChanged.dispatch({ lastJoke: {} }, "local");
    await chrome.storage.onChanged.dispatch({ dailyPopupEnabled: { newValue: true } }, "sync");
    await flush();
    expect(chrome.alarms.create).not.toHaveBeenCalled();
    expect(chrome.alarms.clear).not.toHaveBeenCalled();
  });

  it("logs instead of leaving an unhandled rejection when syncing fails", async () => {
    await load({ store: ON });
    chrome.alarms.get.mockRejectedValueOnce(new Error("alarms down"));
    await chrome.storage.onChanged.dispatch({ dailyPopupEnabled: { newValue: true } }, "local");
    await flush();
    expect(console.error).toHaveBeenCalledWith("Could not schedule the daily popup:", expect.any(Error));
  });
});

describe("ensureDailyAlarm", () => {
  it("creates the hourly alarm when it is missing", async () => {
    const bg = await load();
    await bg.ensureDailyAlarm();
    expect(chrome.alarms.create).toHaveBeenCalledWith(bg.ALARM_NAME, {
      delayInMinutes: bg.CHECK_PERIOD_MINUTES,
      periodInMinutes: bg.CHECK_PERIOD_MINUTES
    });
  });

  it("does not reset an existing alarm with the current schedule", async () => {
    const bg = await load({ alarms: { dailyPopup: { periodInMinutes: 60, scheduledTime: 123 } } });
    await bg.ensureDailyAlarm();
    expect(chrome.alarms.create).not.toHaveBeenCalled();
  });

  it("replaces a legacy alarm left with the old daily period", async () => {
    const bg = await load({ alarms: { dailyPopup: { periodInMinutes: 1440 } } });
    await bg.ensureDailyAlarm();
    expect(chrome.alarms.create).toHaveBeenCalledTimes(1);
    expect(chrome.alarms.map.get("dailyPopup").periodInMinutes).toBe(60);
  });
});

describe("onInstalled", () => {
  it("schedules nothing on a fresh install (opt-in)", async () => {
    await load();
    await chrome.runtime.onInstalled.dispatch({ reason: "install" });
    await flush();
    expect(chrome.alarms.create).not.toHaveBeenCalled();
  });

  it("clears an alarm left by an older version when the setting is off", async () => {
    await load({ alarms: { dailyPopup: { periodInMinutes: 60 } } });
    await chrome.runtime.onInstalled.dispatch({ reason: "update" });
    await flush();
    expect(chrome.alarms.map.has("dailyPopup")).toBe(false);
  });

  it("ensures the alarm on install or update when enabled", async () => {
    await load({ store: ON });
    await chrome.runtime.onInstalled.dispatch({ reason: "install" });
    await flush();
    expect(chrome.alarms.map.get("dailyPopup")).toEqual({ delayInMinutes: 60, periodInMinutes: 60 });
  });

  it("logs instead of leaving an unhandled rejection when the alarms API fails", async () => {
    await load({ store: ON });
    chrome.alarms.get.mockRejectedValueOnce(new Error("alarms down"));
    await chrome.runtime.onInstalled.dispatch({ reason: "update" });
    await flush();
    expect(console.error).toHaveBeenCalledWith("Could not schedule the daily popup:", expect.any(Error));
  });
});

describe("onStartup", () => {
  it("schedules nothing on startup when the daily joke is off", async () => {
    await load();
    await chrome.runtime.onStartup.dispatch();
    expect(chrome.alarms.create).not.toHaveBeenCalled();
  });

  it("keeps the existing alarm and schedules a one-shot startup check", async () => {
    await load({ store: ON, alarms: { dailyPopup: { periodInMinutes: 60 } } });
    await chrome.runtime.onStartup.dispatch();
    expect(chrome.alarms.create).toHaveBeenCalledTimes(1);
    expect(chrome.alarms.create).toHaveBeenCalledWith("dailyPopupStartup", { delayInMinutes: 1 });
  });

  it("logs instead of leaving an unhandled rejection when scheduling fails", async () => {
    await load({ store: ON });
    chrome.alarms.create.mockRejectedValue(new Error("quota"));
    await chrome.runtime.onStartup.dispatch();
    await flush();
    expect(console.error).toHaveBeenCalledWith("Could not schedule the daily popup:", expect.any(Error));
  });
});

describe("onAlarm", () => {
  it.each(["dailyPopup", "dailyPopupStartup"])("opens the popup window when %s fires", async (name) => {
    await load({ store: ON });
    await chrome.alarms.onAlarm.dispatch({ name });
    await flush();
    expect(chrome.windows.create).toHaveBeenCalledWith({
      url: "popup.html?daily=1",
      type: "popup",
      width: 500,
      height: 600,
      focused: true
    });
  });

  it("opens nothing when an alarm fires while the daily joke is off", async () => {
    await load();
    await chrome.alarms.onAlarm.dispatch({ name: "dailyPopup" });
    await flush();
    expect(chrome.windows.create).not.toHaveBeenCalled();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it("ignores unrelated alarms", async () => {
    await load();
    await chrome.alarms.onAlarm.dispatch({ name: "somethingElse" });
    await flush();
    expect(chrome.storage.local.get).not.toHaveBeenCalled();
    expect(chrome.windows.create).not.toHaveBeenCalled();
  });
});

describe("showPopupIfOwed", () => {
  it("records today's date and opens one window", async () => {
    const bg = await load({ store: ON });
    await bg.showPopupIfOwed();
    expect(chrome.storage.local.data.lastPopupDate).toBe(new Date().toDateString());
    expect(chrome.windows.create).toHaveBeenCalledTimes(1);
  });

  it("does nothing when today's popup was already shown", async () => {
    const bg = await load({ store: { ...ON, lastPopupDate: new Date().toDateString() } });
    await bg.showPopupIfOwed();
    expect(chrome.windows.create).not.toHaveBeenCalled();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it("shows the popup again on a new day", async () => {
    const bg = await load({ store: { ...ON, lastPopupDate: "Mon Jan 01 2001" } });
    await bg.showPopupIfOwed();
    expect(chrome.windows.create).toHaveBeenCalledTimes(1);
  });

  it("restores the previous date when the window cannot be opened", async () => {
    const bg = await load({ store: { ...ON, lastPopupDate: "Mon Jan 01 2001" } });
    chrome.windows.create.mockRejectedValueOnce(new Error("no browser window"));
    await expect(bg.showPopupIfOwed()).rejects.toThrow("no browser window");
    expect(chrome.storage.local.data.lastPopupDate).toBe("Mon Jan 01 2001");
  });

  it("removes the date instead of storing null when there was no previous popup", async () => {
    const bg = await load({ store: ON });
    chrome.windows.create.mockRejectedValueOnce(new Error("no browser window"));
    await expect(bg.showPopupIfOwed()).rejects.toThrow();
    expect("lastPopupDate" in chrome.storage.local.data).toBe(false);
    expect(chrome.storage.local.remove).toHaveBeenCalledWith("lastPopupDate");
  });
});

describe("showPopupIfOwed: day rollover", () => {
  // Only Date is faked: flush() and the mock's promises keep using real timers.
  const at = (...parts) => vi.setSystemTime(new Date(...parts));

  it("shows once per calendar day: owed after rollover, not again the same day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at(2024, 4, 6, 9);
    const bg = await load({ store: ON });
    await bg.showPopupIfOwed();
    expect(chrome.storage.local.data.lastPopupDate).toBe("Mon May 06 2024");
    expect(chrome.windows.create).toHaveBeenCalledTimes(1);

    at(2024, 4, 6, 22);
    await bg.showPopupIfOwed();
    expect(chrome.windows.create).toHaveBeenCalledTimes(1);

    at(2024, 4, 7, 8);
    await bg.showPopupIfOwed();
    expect(chrome.windows.create).toHaveBeenCalledTimes(2);
    expect(chrome.storage.local.data.lastPopupDate).toBe("Tue May 07 2024");
  });

  it("rolls over at local midnight, using the same day string as todayString()", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at(2024, 4, 6, 23, 59, 59, 999);
    const bg = await load({ store: ON });
    await bg.showPopupIfOwed();
    expect(chrome.storage.local.data.lastPopupDate).toBe(todayString());
    expect(chrome.storage.local.data.lastPopupDate).toBe("Mon May 06 2024");

    await bg.showPopupIfOwed();
    expect(chrome.windows.create).toHaveBeenCalledTimes(1);

    at(2024, 4, 7, 0, 0, 0, 0);
    await bg.showPopupIfOwed();
    expect(chrome.windows.create).toHaveBeenCalledTimes(2);
    expect(chrome.storage.local.data.lastPopupDate).toBe(todayString());
    expect(chrome.storage.local.data.lastPopupDate).toBe("Tue May 07 2024");
  });

  it("treats a day recorded by an older version in the same format as today's", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at(2024, 4, 6, 15);
    const bg = await load({ store: { ...ON, lastPopupDate: new Date(2024, 4, 6, 1).toDateString() } });
    await bg.showPopupIfOwed();
    expect(chrome.windows.create).not.toHaveBeenCalled();
  });
});

describe("showPopupIfOwed: user state", () => {
  it.each(["idle", "locked"])("skips while the user is %s and leaves today unrecorded", async (state) => {
    const bg = await load({ store: ON });
    chrome.idle.queryState.mockResolvedValue(state);
    await bg.showPopupIfOwed();
    expect(chrome.windows.create).not.toHaveBeenCalled();
    expect("lastPopupDate" in chrome.storage.local.data).toBe(false);

    // The next tick retries once the user is back.
    chrome.idle.queryState.mockResolvedValue("active");
    await bg.showPopupIfOwed();
    expect(chrome.windows.create).toHaveBeenCalledTimes(1);
    expect(chrome.storage.local.data.lastPopupDate).toBe(new Date().toDateString());
  });

  it("skips while the focused window is fullscreen and leaves today unrecorded", async () => {
    const bg = await load({ store: ON });
    chrome.windows.getLastFocused.mockResolvedValue({ id: 5, state: "fullscreen" });
    await bg.showPopupIfOwed();
    expect(chrome.windows.create).not.toHaveBeenCalled();
    expect("lastPopupDate" in chrome.storage.local.data).toBe(false);

    chrome.windows.getLastFocused.mockResolvedValue({ id: 5, state: "normal" });
    await bg.showPopupIfOwed();
    expect(chrome.windows.create).toHaveBeenCalledTimes(1);
  });

  it("still opens when there is no focused window to inspect", async () => {
    const bg = await load({ store: ON });
    chrome.windows.getLastFocused.mockRejectedValue(new Error("No last-focused window"));
    await bg.showPopupIfOwed();
    expect(chrome.windows.create).toHaveBeenCalledTimes(1);
  });

  it("does not ask about user state when today's popup is already shown", async () => {
    const bg = await load({ store: { ...ON, lastPopupDate: new Date().toDateString() } });
    await bg.showPopupIfOwed();
    expect(chrome.idle.queryState).not.toHaveBeenCalled();
  });
});

describe("checkAndShowPopup", () => {
  it("serializes overlapping checks so only one window opens", async () => {
    const bg = await load({ store: ON });
    await Promise.all([bg.checkAndShowPopup(), bg.checkAndShowPopup(), bg.checkAndShowPopup()]);
    expect(chrome.windows.create).toHaveBeenCalledTimes(1);
  });

  it("logs a failed check and lets the next check retry", async () => {
    const bg = await load({ store: ON });
    chrome.windows.create.mockRejectedValueOnce(new Error("no browser window"));
    await bg.checkAndShowPopup();
    expect(console.error).toHaveBeenCalledWith("Daily popup check failed:", expect.any(Error));
    await bg.checkAndShowPopup();
    expect(chrome.windows.create).toHaveBeenCalledTimes(2);
  });
});
