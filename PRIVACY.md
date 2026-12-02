# Privacy Policy — Live Caption Saver

_Last updated: 2 December 2026_

Live Caption Saver is a Chrome extension that turns the audio of a browser tab into text and saves that text on your computer. This policy explains what it handles and where that data goes.

## Summary

- The extension has **no servers**, **no analytics**, **no ads** and **no tracking**.
- Everything it saves stays in your browser's local extension storage, or in files you choose to save.
- By default, speech is recognized **on your device**. Audio is sent to Google only if you turn off **On-device only** yourself.

## What the extension handles

| Data | Why | Where it is kept |
|---|---|---|
| Audio of the tab you choose to caption | Turned into text by Chrome's speech recognition | Not stored. Processed in memory while captioning runs |
| Caption text, timestamps, confidence scores | The transcript you are saving | `chrome.storage.local` on your device |
| Title and URL of the captioned tab | Labels each saved session | `chrome.storage.local` on your device |
| Translations and AI answers you turn on | Shown next to each line | `chrome.storage.local` on your device |
| Ask AI chat (your questions and the answers) | Kept with the session so you can reread it | `chrome.storage.local` on your device |
| Settings (language, word fixes, optional name, AI instructions) | Remembers your choices | `chrome.storage.local` on your device |

Audio is captured only after you click the toolbar icon and press **Start**, and only from that tab. Capturing stops when you press **Stop**, close the panel, or the tab's audio ends.

## Where data can go

- **On-device speech recognition (default):** audio is processed by Chrome's built-in speech engine on your computer and does not leave it.
- **Server speech recognition (optional):** if you untick **On-device only**, Chrome sends the tab audio to Google's speech service to get the text. Google's privacy policy covers that processing: https://policies.google.com/privacy
- **Translation, question answering and Ask AI chat (optional):** these use Chrome's built-in on-device Translator and Gemini Nano. Your transcript and chat questions are processed on your device. The first time you use one, Chrome may download a language or AI model from Google. Your transcript is not sent with that download.
- **Exports and live file:** TXT, SRT, JSON and JSONL exports, clipboard copies, and the optional live `.jsonl` file are written only where you choose.

The extension's own code makes no network requests and loads no remote code.

## Sharing and selling

The developer receives none of your data, so nothing is sold, shared or transferred to third parties. Data is not used for advertising, credit decisions or any purpose other than the extension's single purpose of captioning and saving tab audio.

## Keeping and deleting data

Saved sessions stay until you delete them. You can delete any session with **Del** under **Saved sessions**. Removing the extension deletes all of its stored data. Files you exported are yours to keep or delete.

## Children

The extension is not directed at children under 13 and collects no personal information from anyone.

## Changes

If this policy changes, the new version will be published in this repository with a new date.

## Contact

Open an issue in this project's GitHub repository.
