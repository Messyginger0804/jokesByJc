// Storage key names and the date helper shared by popup.js and background.js.
// Chrome-free on purpose: the popup cannot import background.js (it registers listeners).

// Written by the popup toggle; the worker reads it and schedules the daily alarm.
export const DAILY_POPUP_KEY = "dailyPopupEnabled";
// The calendar day a joke was last shown, as todayString(). Written by the worker and the popup.
export const LAST_POPUP_DATE_KEY = "lastPopupDate";
// The joke cache the popup writes and reads.
export const LAST_JOKE_KEY = "lastJoke";
// The setups of the last few jokes shown, newest first, so a new joke is not a recent repeat.
export const RECENT_SETUPS_KEY = "recentSetups";
export const RECENT_SETUPS_LIMIT = 20;

// The local calendar day as a string. Same format older versions stored in lastPopupDate.
export function todayString(time = Date.now()) {
  return new Date(time).toDateString();
}
