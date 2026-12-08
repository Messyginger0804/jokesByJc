import { describe, it, expect } from "vitest";
import { DAILY_POPUP_KEY, LAST_POPUP_DATE_KEY, LAST_JOKE_KEY, RECENT_SETUPS_KEY, RECENT_SETUPS_LIMIT, todayString } from "../../storage-keys.js";

describe("storage keys", () => {
  it("keeps the key names already stored by earlier versions", () => {
    expect(DAILY_POPUP_KEY).toBe("dailyPopupEnabled");
    expect(LAST_POPUP_DATE_KEY).toBe("lastPopupDate");
    expect(LAST_JOKE_KEY).toBe("lastJoke");
    expect(RECENT_SETUPS_KEY).toBe("recentSetups");
    expect(RECENT_SETUPS_LIMIT).toBe(20);
  });
});

describe("todayString", () => {
  it("uses the toDateString format that older versions stored in lastPopupDate", () => {
    expect(todayString()).toBe(new Date().toDateString());
  });

  it("formats a given time in the local calendar day", () => {
    const noon = new Date(2024, 4, 6, 12).getTime();
    expect(todayString(noon)).toBe("Mon May 06 2024");
  });
});
