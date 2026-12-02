# Chrome Web Store submission

Copy these into the Chrome Web Store Developer Dashboard (https://chrome.google.com/webstore/devconsole).

Upload: `dist/live-caption-saver-<version>.zip` (build it with `./scripts/package.sh`).

---

## Store listing tab

**Name:** Live Caption Saver

**Summary (max 132 chars):**
Caption any tab's audio with Chrome's on-device speech recognition and save every line. Export, translate and search later.

**Category:** Productivity (alternative: Accessibility)

**Language:** English

**Description:**

```
Live Caption Saver turns the audio of any Chrome tab into text and keeps it.

Chrome's Live Caption shows captions and then they're gone. Live Caption Saver saves every line, with timestamps, so you can read, export or reuse a meeting, lecture, webinar or video later.

PRIVATE BY DEFAULT
• Speech is recognized on your computer with Chrome's built-in speech engine.
• No accounts, no servers, no analytics, no ads.
• Transcripts are stored only in your browser.

FEATURES
• Caption any tab while it keeps playing out loud.
• Sessions are saved automatically, and you can reopen them any time.
• Export to TXT, SRT subtitles, JSON or JSONL, or copy to the clipboard.
• AI instruction templates (engineer, meeting, interview, sales, support, student and more), plus your own.
• Auto punctuation and custom word fixes ("heard => correct").
• On-device translation of every line with Chrome's built-in Translator.
• Optional on-device question answering with Gemini Nano: draft short replies to questions heard in a call.
• Ask AI: chat with Gemini Nano about the transcript. Ask for a summary, decisions or action items, all on-device.
• 11 speech languages: English (US/UK), Spanish, French, German, Italian, Portuguese, Japanese, Korean, Chinese and Hindi.

HOW TO USE
1. Open the tab with audio and click the extension icon.
2. The first time, click "Download speech model".
3. Click "Start".
4. Click "Stop". The session is saved under "Saved sessions".

REQUIREMENTS
Desktop Chrome 139 or later. Translation and question answering need Chrome's built-in AI features and are optional. Some DRM-protected media cannot be captured.

Open source (MIT): https://github.com/vkopitsa/live-caption-saver
```

**Graphic assets:**
- Store icon 128×128: `icons/128.png` (the manifest icon; the 128 icon should have about 16 px of transparent padding).
- Screenshots, 1280×800 PNG, ready to upload in this order:
  1. `store/screenshots/translation-answers.png`: captions, Chinese translation and AI answers
  2. `store/screenshots/templates.png`: AI instruction templates
  3. `store/screenshots/settings.png`: settings panel
- Small promo tile 440×280: `store/promo/tile-440x280.png`. To change it, edit `store/promo/tile.html` and run `./scripts/promo-tile.sh` (needs Google Chrome).

**Official URL / Homepage:** `https://github.com/vkopitsa/live-caption-saver`
**Support URL:** `https://github.com/vkopitsa/live-caption-saver/issues`

---

## Privacy practices tab

**Single purpose:**

```
Live Caption Saver captions the audio of a browser tab the user chooses, using Chrome's speech recognition, and saves the captions locally so the user can review and export them.
```

**Permission justifications:**

| Permission | Justification |
|---|---|
| `tabCapture` | Captures the audio of the tab the user chooses, only after they click "Start", so it can be turned into captions. The audio is played back so the tab stays audible. Audio is not stored. |
| `activeTab` | Reads the title and URL of the tab being captioned when the user starts captioning, to label the saved session. |
| `sidePanel` | The extension's whole interface is a side panel that opens when the user clicks the toolbar icon. |
| `storage` | Saves the user's settings and caption sessions locally in chrome.storage.local. |
| `unlimitedStorage` | Long transcripts (hours of meetings or lectures) can exceed the default 10 MB local storage quota. Data stays on the device. |

**Remote code:** No, I am not using remote code. (All JavaScript is packaged in the extension. No eval, no remote scripts.)

**Data usage** — tick:
- ☑ **Website content** — tab audio is transcribed to text, and the tab title/URL is saved with the transcript.
- ☑ **Personally identifiable information** — only if the user writes their name into the AI instructions text.

Leave everything else unticked.

Certify all three:
- ☑ I do not sell or transfer user data to third parties, outside of the approved use cases
- ☑ I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- ☑ I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** `https://github.com/vkopitsa/live-caption-saver/blob/main/PRIVACY.md`

---

## Distribution tab

- Visibility: Public (or Unlisted for a soft launch)
- Regions: All regions
- Pricing: Free

## Reviewer notes (optional "Test instructions")

```
1. Open any tab with speech audio (e.g. a YouTube talk).
2. Click the toolbar icon. The side panel opens.
3. Click "Download speech model" (first run only), then "Start".
4. Captions appear in the panel. Click "Stop"; the session appears under "Saved sessions". Use "Export ▾" to download TXT/SRT/JSON. Click "✦ Ask AI" to chat about the transcript (needs Gemini Nano in Chrome).
No account or login is needed.
```
