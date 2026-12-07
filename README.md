# Quire

A private novel-writing desk, in the spirit of Scrivener. Runs on MediaHubb, works on desktop and phone.

- **Write**: binder of chapters and scenes, a clean page with autosave, focus mode, snapshots (older versions every 30 minutes).
- **Corkboard**: scenes as index cards, drag to reorder.
- **Outline**: every scene in a table with synopsis, POV, status and word goal, plus book target, daily goal, streak and deadline.
- **Story bible**: characters, places and lore with facts, a picture, and the scenes they appear in. Research folder for photos, PDFs and links.
- **Notes**: quick capture (typed, voice or photo), tagged to characters, places, chapters or scenes. The phone opens here.
- **Sprint timer** with words written per sprint.
- **Assistant** on the home server's Ollama: questions about the book, continuity check, scene summaries, brainstorming, rewording, drafting.
- **Export**: Word (.docx, manuscript format), ebook (.epub), PDF (book size or letter, via the print window).

One writer per Quire: the first account (made from the home network) is the only one.

## Run

```
docker compose up -d --build      # http://<server>:8112
```

Data lives in `./data` (books, scenes, snapshots, uploaded files). Updates: `./update.sh`.
Forgot the password: `docker exec quire node lib/reset-password.js 'new password'`, then `docker restart quire`.

Settings (compose.yaml): `OLLAMA_URL`, `OLLAMA_MODEL` (default qwen2.5:7b), `OLLAMA_CTX` (default 8192).

## Android app

`android/` is a small WebView shell (package app.quire.writer) that adds voice notes, camera photos, downloads,
printing to PDF, share-to-Quire and the back button. Build it without Gradle: `KEYSTORE=/path/quire.keystore android/build.sh`
(needs Ubuntu packages aapt apksigner dalvik-exchange android-sdk-platform-23 zipalign and a JDK; keep the same
keystore for every update). Copy the APK to `public/quire.apk`; it's served at `/quire.apk`.

## Test

`npm test` runs a quick end-to-end check against a temporary data folder.

## Listen (0.2.0)

Quire can read your book aloud in your own voice, using [VoiceStudio](https://voicestudio.sh) on your laptop.
Open VoiceStudio on the laptop, open Quire in a browser on that same laptop, and go to **Listen**. Pick your
cloned voice and press **Narrate**. Each chapter is sent to VoiceStudio's local API (`http://localhost:3900`),
and the finished audio is saved in Quire (`data/books/<id>/narration/`), private to you. Chapters you edit
afterwards are marked "Text changed since" so you can read them again. You can listen on any device.
If VoiceStudio won't talk to the browser, download the narration script (Markdown, one `#` heading per
chapter), make the audiobook in VoiceStudio's own Narrate screen, and add each chapter's audio with ⋯.
Test stand-in: `node test/fake-voicestudio.js` answers on port 3900.
