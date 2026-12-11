# Live Caption Saver

**[Get it from the Chrome Web Store](https://chromewebstore.google.com/detail/live-caption-saver/gkgboggkjpccpdlhnamgmkldlaighhfg)**

A Chrome extension that captions the audio of any tab with Chrome's **on-device** speech recognition and saves every line, so you can search, export, translate or get answers from it later.

Live Caption in Chrome shows captions and then they are gone. This extension keeps them.

- **Private by default.** Speech is recognized on your computer. No servers, no accounts, no analytics.
- **Keeps the tab audible** while it captions.
- **Saves automatically.** Every session is kept until you delete it.
- **Exports** to TXT, SRT subtitles, JSON and JSONL, or copies to the clipboard.
- **Translates** each line on-device with Chrome's built-in Translator.
- **Answers questions** heard in a call or talk with Chrome's on-device Gemini Nano.
- **Ask AI**: chat with Gemini Nano about the transcript ("summarize this", "what did they decide?"), on-device.

## Screenshots

**Captioning a video with live Chinese translation and suggested answers** (red "Me" lines are Gemini Nano's replies to questions it heard):

![Captions with Chinese translation and AI answers](docs/screenshots/translation-answers.webp)

**AI instruction templates:** pick how replies should sound and which lines need a reply:

![AI instruction templates](docs/screenshots/templates.webp)

**Settings panel:**

![Settings panel](docs/screenshots/settings.webp)

## Requirements

- Desktop Chrome **139 or later** (Windows, macOS, Linux, ChromeOS).
- On-device speech recognition needs Chrome to download a speech model the first time (one click in the panel).
- Translation and question answering need Chrome's built-in AI APIs (Translator, Prompt API / Gemini Nano). They are optional, and the rest of the extension works without them.

## Install

### From the Chrome Web Store

[**Install Live Caption Saver**](https://chromewebstore.google.com/detail/live-caption-saver/gkgboggkjpccpdlhnamgmkldlaighhfg), then pin it to the toolbar.

### From source

1. Clone or download this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the project folder.
4. Pin **Live Caption Saver** to the toolbar.

## Use

1. Go to the tab that is playing audio and click the extension icon. The side panel opens.
2. The first time only, click **Download speech model**.
3. Click **Start**. The tab stays audible.
   - If Chrome shows a share picker instead, choose the tab and keep **Also share tab audio** ticked.
4. Optional: click **✦ Ask AI** to open a chat and ask questions about the transcript, during or after recording.
5. Click **Stop**. The session is saved. To come back to it later, click it under **Saved sessions**.

### Saved sessions

Open **Saved sessions** and click any session to load it into the main view. A bar above the transcript shows which session you are viewing. Click **✕ Close** to clear the view. With a saved session loaded you can:

- click **✦ Ask AI** to ask questions about it (its earlier chat comes back too)
- export it, or translate it with **Translate all**

Each row also has **TXT**, **SRT**, **JSON** and **Del** buttons. Stop recording before opening another session.

## Features

| Setting | What it does |
|---|---|
| **Language** | Speech language: English (US/UK), Spanish, French, German, Italian, Portuguese (BR), Japanese, Korean, Chinese, Hindi |
| **On-device only** | On by default. Untick to use Google's speech server for languages with no local model |
| **Auto punctuation** | Asks the engine for `.` `,` `?` and capitals |
| **Auto-scroll** | On by default. While recording, keeps the newest line, translation and answer in view. Untick it to scroll back and read without being pulled down |
| **Word fixes** | One rule per line, `heard => correct`, applied to new lines. The original text is kept as `raw` |
| **Translate to** | Translates each finished line on-device, and the in-progress line about 4 times a second. Show **Original + translation** or **Translation only**. **Translate all** translates an older session |
| **Answer questions** | Gemini Nano drafts a short first-person reply to questions heard in the transcript, **Automatically** or **When I click "Answer"**. **Smart question detection** lets the model catch questions without a `?`. The AI instructions (system prompt) are editable |
| **AI instructions templates** | Pick how replies should sound: Meeting participant (default), Senior software engineer, Job interview candidate, Sales call, Customer support agent, Student in a class or lecture, Language learner, or Casual chat. Each template has two texts: **How to reply** (the reply style) and **Which lines need a reply** (the rules **Smart question detection** uses, so an interview template catches "tell me about…" and a sales template catches objections). Edit either one (the template is then marked *edited*, and **Reset to default** restores both), or click **+ New** to save both texts as your own template under **My templates**. To let the AI know your name, write it in the text, e.g. *The user's name is Alex.* |
| **✦ Ask AI** | Opens a chat under the transcript. Gemini Nano answers your questions from the current transcript, live or saved, and remembers the last few questions. Enter sends, Shift+Enter adds a new line. The chat is saved with the session (in JSON exports). **Clear** empties it. Very long transcripts are trimmed to the most recent part that fits the model |

### Export formats

Click **Export ▾** under the transcript and choose a format:

- **TXT**: timestamped lines, with answers shown as `Me:`
- **SRT**: subtitles
- **JSON**: the whole session, including the Ask AI chat
- **JSONL**: one caption per line, `{session, i, start, end, at, text, confidence}`

`start` and `end` are milliseconds from the start of the session. `at` is the wall-clock time in ISO format. TXT, SRT and Copy follow the current view. JSON and JSONL always include both the original and the translation.

## Privacy

Everything is stored in the extension's local storage on your device. The extension's code makes no network requests. Audio goes to Google only if you untick **On-device only**. See [PRIVACY.md](PRIVACY.md).

## Permissions

| Permission | Why |
|---|---|
| `tabCapture` | Read the audio of the tab you choose to caption |
| `activeTab` | Get the current tab's title and URL to label the session |
| `sidePanel` | Show the extension in Chrome's side panel |
| `storage` | Save sessions and settings locally |
| `unlimitedStorage` | Let long transcripts exceed the default 10 MB storage limit |

## Limitations

- Chrome does not let extensions capture some DRM-protected media.
- Desktop Chrome only. Side panels and tab capture are not available on Android.

## Troubleshooting

- **"No on-device model for this language"**: untick **On-device only**, or choose another language.
- **Model download fails**: try again, or check `chrome://components` for the speech (SODA) component.
- **Debug logs**: right-click inside the side panel, choose **Inspect**, and filter the console by `[LCS]`.

## Development

No build step. Edit the files and click **Reload** on `chrome://extensions`.

```
manifest.json    Manifest V3
background.js    Opens the side panel on toolbar click
panel.html/css/js  Side panel UI, capture, recognition, storage, export
icons/           Toolbar and store icons
docs/screenshots/  Screenshots used in this README
store/           Chrome Web Store listing text and 1280×800 store screenshots
scripts/package.sh  Builds the upload zip into dist/
scripts/promo-tile.sh  Renders the 440×280 store promo tile
```

To build the zip for the Chrome Web Store:

```bash
./scripts/package.sh
```

## License

[MIT](LICENSE)
