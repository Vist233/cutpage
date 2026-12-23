<div align="center">

# cutpage

**A video editor in one HTML file.**<br>
No install. No account. No upload. No watermark. 660 KB.

English | [简体中文](README.zh-CN.md)

<img src="docs/editor-en.png" width="900" alt="cutpage: files on the left, the picture in the middle, a timeline with clips, text and music below">
</div>

## Start

1. Download [`cutpage.html`](https://github.com/Vist233/cutpage/releases/latest/download/cutpage.html).
2. Open it in Chrome or Edge on a computer.
3. Drop in your videos.

It also works without the internet. Your files never leave your computer.

## What it does

- **Cut, trim, reorder, join** clips on a timeline, with pictures and sound waves. Undo everything.
- **Cut silences.** One click finds the pauses in a talk or screen recording and removes them. You choose how quiet and how long.
- **Text and subtitles.** Drag text where you want it. Open and save `.srt` and `.vtt`.
- **Music and photos.** Put a song under the clips, set each volume.
- **Speed** from a quarter to four times.
- **16:9, 9:16, 1:1, 4:5** with one click. Fill the frame, or show the whole picture on a soft background.
- **Export** MP4 in 720p to 4K, at 24 to 60 frames a second. Encoding is done by your own browser, with the graphics card when it can.
- English and Chinese.

| Key | Does | Key | Does |
|---|---|---|---|
| Space | play, pause | ← → | one frame (with Shift: one second) |
| S | split at the playhead | Ctrl/⌘ Z | undo (with Shift: redo) |
| Delete | delete the selected piece | Ctrl/⌘ wheel | zoom the timeline |

## Good to know

- **Browsers.** Tested automatically in Chrome and Firefox. Safari is untested. Phones are too small for it.
- **Formats.** MP4, MOV, WebM, MKV, MP3, WAV, OGG, FLAC and more, as far as your browser can decode them. HEVC from iPhones depends on the computer.
- **Sound.** Where the browser cannot write AAC (Chrome on Linux, Firefox), the MP4 gets Opus sound. Most players are fine with that, some phones and editors are not.
- **Nothing is saved between visits yet.** Finish and export before you close the tab; it warns you.
- One video track, no transitions, effects or automatic captions. If you need those, use [OpenCut](https://github.com/OpenCut-app/OpenCut), Kdenlive or DaVinci Resolve.
- Speed changes the pitch of the sound.
- How fast is it? A 33-second 1080p trailer became a 720p MP4 in 22 seconds on 8 cloud processor cores without a graphics card (`node test/speed.mjs`).

## Work on it

```sh
npm install && npx playwright install chrome     # tests also need ffmpeg
npm test     # builds cutpage.html, edits real files in Chrome, and measures the exported video
```

Plain JavaScript in `src/`. Reading and writing video files is the work of the excellent [Mediabunny](https://mediabunny.dev) (MPL-2.0), on top of WebCodecs.

MIT licence; the file contains Mediabunny under the [MPL-2.0](https://github.com/Vanilagy/mediabunny/blob/main/LICENSE). Picture above: *Big Buck Bunny*, © Blender Foundation, CC BY 3.0.
