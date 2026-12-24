<div align="center">

# cutpage

**You make the big decisions, your AI does the fine work. A video editor in one HTML file.**<br>
No install. No account. No upload. No watermark. 740 KB.

English | [简体中文](README.zh-CN.md)

<img src="docs/editor-en.png" width="900" alt="cutpage: files on the left, the picture in the middle, a timeline with clips, text and music below">
</div>

## Start

**[Use it online](https://cutpage.zhangyvjing.com/)** (your files still stay on your computer), or keep it as a file:

1. Download [`cutpage.html`](https://github.com/Vist233/cutpage/releases/latest/download/cutpage.html).
2. Open it in Chrome or Edge on a computer.
3. Drop in your videos.

It also works without the internet (only the speech recogniser has to be downloaded once). Your files never leave your computer.

## What it does

- **Cut, trim, reorder, join** clips on a timeline, with pictures and sound waves. Undo everything.
- **Cut silences.** One click finds the pauses in a talk or screen recording and removes them. You choose how quiet and how long.
- **Text and subtitles.** Drag text where you want it. Open and save `.srt` and `.vtt`.
- **Picture on top.** Lay a video, photo or logo over the others, drag it into place, resize it.
- **Crop, turn, mirror, fade, colours.** Zoom into a clip, turn a sideways phone video, set brightness, contrast and saturation.
- **Music, photos, your voice.** Put a song under the clips, or record yourself while the video plays.
- **Speed** from a quarter to four times; voices keep their pitch.
- **16:9, 9:16, 1:1, 4:5** with one click. Fill the frame, or show the whole picture on a soft background.
- **It keeps your work.** Close the tab, open the file again, and go on.
- **Export** MP4 in 720p to 4K, at 24 to 60 frames a second. Encoding is done by your own browser, with the graphics card when it can. Or save one picture as PNG.
- English and Chinese.

| Key | Does | Key | Does |
|---|---|---|---|
| Space | play, pause | ← → | one frame (with Shift: one second) |
| S | split at the playhead | Ctrl/⌘ Z | undo (with Shift: redo) |
| D | copy the selected piece | Ctrl/⌘ wheel | zoom the timeline |
| Delete | delete the selected piece | | |

## Edit together with your AI

1. Click *Open a folder* (Chrome or Edge) and choose the folder with your videos.
2. Start your AI in that folder. Any agent that can read and write files will do: no plug-in and no server.
3. Click *Edit with AI*, copy the text, and give it to your AI.

<div align="center"><img src="docs/folder-en.png" width="900" alt="An open folder: files on the left, the video in the middle, and on the right the list of what the AI did"><br><sub>The steps in this picture come from a script (<code>docs/folder.mjs</code>).</sub></div>

**You** put clips in order, cut roughly, and say what you want: for the whole video, for one clip, or for one moment (*Note here*). *Leave as it is*, *No sound* and *Only between* are fixed: cutpage refuses any step of the AI that breaks them.

**The AI** does the fine work, and you see each change at once. It can
- see the video and the raw files, read what is said with the time of each word, find pauses, scenes and the beat of music;
- cut out slips and repeats, write subtitles from speech, lower the music while you speak, move in on a detail, hide a face or an address, melt one clip into the next;
- check its own work: black pictures, cuts in the middle of a sound, texts nobody can read in time, sound that is too loud.

**Then you judge.** *What the AI did* lists every step. Click one to go there, take it back, or say *Looks good*.

How it works: the edit is `cutpage.json` in your folder. The AI writes its steps into `cutpage-ai/do.json` and reads the answer from `cutpage-ai/done.json`; `cutpage-ai/HOW.md` explains all 27 tools to it. Keep the tab open, it may be in the background.

An AI that controls your browser can edit without a folder, too: `cutpage.help()` explains everything, `await cutpage.run("cut_out", { ranges: [[2, 4]] })` does a step, and a pointer shows where it works. The same tools are offered through
[WebMCP](https://github.com/webmachinelearning/webmcp) where the browser has it; that standard is still changing.

cutpage itself uploads nothing, and speech is recognised on your computer. What your AI looks at goes to its maker. The online page counts visits with Cloudflare Web Analytics, which sees nothing of your files; the downloaded file has no counter.

## Good to know

- **Browsers.** Tested automatically in Chrome and Firefox. Safari is untested. The page fits a phone-sized window, but a computer is far more comfortable.
- **Formats.** MP4, MOV, WebM, MKV, MP3, WAV, OGG, FLAC and more, as far as your browser can decode them. HEVC from iPhones depends on the computer.
- **Sound.** Where the browser cannot write AAC (Chrome on Linux, Firefox), the MP4 gets Opus sound. Most players are fine with that, some phones and editors are not.
- **Where your work is kept.** In this browser, with a copy of the files, so large videos need that much free space. One edit at a time; *New* removes it. A private window keeps nothing, and the
  page says so. The export is the only copy outside the browser.
- No animated titles, effects library, green screen or stabilising. If you need those, use [OpenCut](https://github.com/OpenCut-app/OpenCut), Kdenlive or DaVinci Resolve.
- **Opening a folder** works in Chrome and Edge only. Subtitles from speech use Whisper: about 80 MB, or 210 MB for the better one, downloaded once from jsDelivr and Hugging Face. It mishears names, so read the subtitles.
- How fast is it? A 33-second 1080p trailer became a 720p MP4 in 22 seconds on 8 cloud processor cores without a graphics card (`node test/speed.mjs`).

## Work on it

```sh
npm install && npx playwright install chrome     # tests also need ffmpeg
npm test                # builds cutpage.html, edits real files in Chrome, and measures the exported video
npm run test:folder     # Linux: a real folder in a real Chrome, needs xvfb, openbox and xdotool
```

Plain JavaScript in `src/`. Reading and writing video files is the work of the excellent [Mediabunny](https://mediabunny.dev) (MPL-2.0), on top of WebCodecs.

MIT licence; the file contains Mediabunny under the [MPL-2.0](https://github.com/Vanilagy/mediabunny/blob/main/LICENSE). Picture above: *Big Buck Bunny*, © Blender Foundation, CC BY 3.0.
