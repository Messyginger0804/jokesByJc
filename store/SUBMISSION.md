# Chrome Web Store submission: Jokes By JC v4.5

Everything needed to update the published listing. Upload is done by hand in the Chrome Web
Store Developer Dashboard; nothing here is automated. The release checklist is "Releasing" in
`README.md`.

- **Store item ID:** STORE_URL_PENDING
- **Store URL:** STORE_URL_PENDING

## Package

- Release: https://github.com/Messyginger0804/jokesByJc/releases/tag/v4.5
- Zip: https://github.com/Messyginger0804/jokesByJc/releases/download/v4.5/jokesByJc-v4.5.zip
- Checksum: https://github.com/Messyginger0804/jokesByJc/releases/download/v4.5/jokesByJc-v4.5.zip.sha256
  (the zip is built by the release workflow, so its sha256 is only known after the tag runs;
  verify with `sha256sum -c jokesByJc-v4.5.zip.sha256` after downloading both files)
- Upload the release zip as-is. Don't rebuild it locally or zip the repo folder.
- Manifest: version 4.5, manifest_version 3, permissions `alarms`, `idle`, `storage`, host permission
  `https://www.byjc.dev/*`, `minimum_chrome_version` 116 (not a permission; `AbortSignal.any`). No content scripts, no remote code, `web_accessible_resources` empty. A `commands` entry (`_execute_action`, suggested key `Alt+Shift+J`) opens the popup from the keyboard. It adds no permission and no install warning; users can remap or clear it at `chrome://extensions/shortcuts`.
- Each later upload needs a higher `version` than the one published (bump it in a PR, then tag).

## Listing fields

- **Name** (from the manifest): Jokes By JC
- **Summary / short description** (manifest `description`, max 132 chars; this is the shipped
  value, 115 chars):
  "Need a laugh? A cartoon pal tells you a joke: setup, a beat, punchline, confetti. Turn on a daily joke if you like."
  The summary shown in the store comes from the manifest, so changing it means a new version. The
  manifest also sets `homepage_url` to `https://www.byjc.dev`.
- **Category:** Fun (alternative: Entertainment, if the dashboard's category list differs)
- **Language:** English
- **Detailed description** (draft, plain text):

```
Jokes By JC brings a quick laugh to your browser. JC, a cartoon character, tells you a joke in two parts: first the setup, then, when you're ready, the punchline.

How it works
- Click the toolbar icon any time and say "Yes" to hear a joke.
- JC types out the setup and points you to the "See the punchline!" button.
- The punchline lands with a laugh and a small burst of confetti. Ask for another whenever you like.
- Optional: tick "Show me a joke once a day (opens a small window)" in the popup and a small joke window opens once a day. It is off by default and you can switch it off again at any time.
- Reopen the popup and your last joke is still there.
- Open the popup from the keyboard with Alt+Shift+J (change it at chrome://extensions/shortcuts).

Comfortable for everyone
- With "reduce motion" turned on in your operating system, animations become simple fades and the confetti and tilt effects are switched off.
- Jokes come from the developer's joke API at byjc.dev, with public joke APIs as a fallback and a few
  bundled jokes for when you are offline. A Copy button copies the joke to your clipboard.

Private by design
- No account, no sign-up, no analytics, no tracking.
- The extension only stores your daily joke setting, the date of the last daily popup and the last jokes shown, locally in your browser.

The popup footer links to the developer's site (dfwsc.com) and blog (www.byjc.dev).
```

## Graphic assets (all in this repo)

| Dashboard field | File | Size |
|---|---|---|
| Store icon | `icons/icon128.png` (also inside the zip) | 128x128 PNG |
| Screenshot 1 | `store/screenshots/01-intro.png` | 1280x800 PNG, no alpha |
| Screenshot 2 | `store/screenshots/02-setup.png` | 1280x800 PNG, no alpha |
| Screenshot 3 | `store/screenshots/03-punchline.png` | 1280x800 PNG, no alpha |
| Screenshot 4 | `store/screenshots/04-another.png` | 1280x800 PNG, no alpha |
| Small promo tile | `store/promo/small-promo-440x280.png` | 440x280 PNG, no alpha |
| Marquee promo tile (optional) | `store/promo/marquee-1400x560.png` | 1400x560 PNG, no alpha |

Download them from the `v4.5` tag (for example
`https://raw.githubusercontent.com/Messyginger0804/jokesByJc/v4.5/store/screenshots/01-intro.png`).
Until v4.2 the 48 and 128 icons were 32x32 images; the store would not accept that 128 icon.
v4.3 and later ship real 16, 48 and 128 icons, and `npm run check:package` now fails on a wrong size.

## Privacy practices tab

**Single purpose:**
"Shows a short, animated joke (setup and punchline) told by a cartoon character whenever the
user opens the toolbar popup, and, only if the user turns it on, once a day in a small window."

**Permission justifications:**
- `alarms`: "Used only when the user turns on the optional daily joke (off by default). It schedules
  an hourly background check so the extension can open one joke window per day. When the setting
  is off, no alarm is created, and any existing one is cleared. There is no other background
  activity."
- `idle`: "Used only when the user turns on the optional daily joke. Before opening the daily joke
  window, the extension asks whether the user is active, and skips the window while they are idle
  or the screen is locked, so it does not open while nobody is there. No idle data is stored or
  sent anywhere."
- `storage`: "Stores, locally on the device, the user's daily joke on/off setting, the date of the last
  daily popup, the most recent joke and the setups of the last 20 jokes shown, so the popup shows
  only once a day (if enabled), can show the last joke again when reopened and avoids repeats. Nothing is synced or sent anywhere."
- Host permission `https://www.byjc.dev/*`: "Fetches jokes (plain JSON text) from the developer's
  own joke API at www.byjc.dev. No user data is sent with the request."
- Remote code: **No.** "All JavaScript is included in the package. The two libraries (Motion and
  canvas-confetti) are bundled in the vendor folder; nothing is loaded or evaluated at runtime
  from a server."

**Data usage** (from reading the source: `background.js`, `popup.js`, `jokes.js`):
- The extension keeps four keys in `chrome.storage.local`: `dailyPopupEnabled` (the daily joke
  setting, a boolean, off when absent), `lastPopupDate` (a date string) and
  `lastJoke` (the joke text, a revealed flag and a timestamp) and `recentSetups` (the opening lines
  of the last 20 jokes shown). Nothing else, and nothing leaves
  the device.
- Network hosts contacted (all in `jokes.js`, GET requests only, four in total):
  `www.byjc.dev` first, then, if that fails or is slow, `official-joke-api.appspot.com`,
  `v2.jokeapi.dev` and `icanhazdadjoke.com` in random order. They carry no user data, cookies
  or identifiers (those servers see the IP address, as with any web request). The extension
  contacts no other host; the footer links to dfwsc.com and www.byjc.dev open only when clicked.
- The jokes are data (plain JSON text) fetched from third-party joke APIs and byjc.dev. They are
  only ever displayed as text; no code is downloaded or evaluated.
- No analytics, accounts, cookies, fingerprinting or tracking. Footer links open only on click.
- Answer for every data category (personally identifiable information, health, financial and
  payment, authentication, personal communications, location, web history, user activity,
  website content): **not collected.**
- Tick all three certifications: data is not sold to third parties; not used or transferred for
  purposes unrelated to the single purpose; not used to determine creditworthiness or for lending.

**Privacy policy:** Determination: **not required.** The store requires a privacy policy URL
only when an extension collects or handles user data, and this one collects none. Leave the
field empty, or, if JC would rather have one (it helps if a reviewer asks about the third-party
joke APIs), publish this text on byjc.dev (for example `https://www.byjc.dev/jokes-privacy`) and
paste the URL:

```
Jokes By JC (Chrome extension) privacy policy

Jokes By JC does not collect, sell or share any personal data. It saves four things locally in your browser: your daily joke setting (off unless you turn it on), the date of the last daily joke window, the last joke shown, and the opening lines of the last 20 jokes shown (kept so jokes do not repeat). These never leave your device and are removed when you uninstall the extension.

To get a joke, the extension sends an anonymous request to www.byjc.dev and, if that is unavailable, to these public joke services: official-joke-api.appspot.com, v2.jokeapi.dev and icanhazdadjoke.com (four hosts in total, and no others). The requests contain no personal information; like any web request, they reveal your IP address to the server that answers. The extension contains no analytics or tracking.

Questions: contact the developer through www.byjc.dev.
```

## Dashboard procedure

The extension is already published, so every release updates the existing item. Never use
**New item**.

1. Sign in at https://chrome.google.com/webstore/devconsole with **JC's** Google account.
   Credentials are JC's: use the browser vault if an entry exists, otherwise ask JC to sign in.
   Never guess or type a password, and never accept one pasted into chat.
2. Open the existing item (see "Store item ID" at the top), go to the **Package** tab and choose
   **Upload new package**. Upload `jokesByJc-v4.5.zip` as downloaded from the release and checked
   against its `.sha256`.
3. **Store listing** tab: only if the listing text, screenshots or promo images changed, paste the
   detailed description and upload the changed assets (the 128 icon, screenshots 01 to 04 in
   order, the small promo tile and, optionally, the marquee). Optional: homepage URL
   `https://www.byjc.dev`.
4. **Privacy practices** tab: only if permissions or data handling changed, update the single
   purpose, the permission justifications, remote code "No", data usage answers and
   certifications above.
5. Save the draft, check that every tab shows no warnings, then **Submit for review** only once JC
   has approved. Review usually takes from a few days to a few weeks; the dashboard and the
   account email show the outcome.

Decisions recorded:
- The once-a-day joke window is now opt-in and off by default (done in v4.4). Windows that open
  unprompted are what a store reviewer flags; the user turns it on with a checkbox in the popup.
- The avatar art is confirmed OK by JC.
