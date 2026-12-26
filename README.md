<div align="center">

# cutpage

**You make the big decisions, your AI does the fine work. A video editor in one HTML file.**<br>
No install. No account. No upload. No watermark. 790 KB.

English | [简体中文](README.zh-CN.md)

<a href="https://cutpage.zhangyvjing.com/about/"><img src="docs/editor-en.png" width="900" alt="cutpage after an AI cut the Moon video: its steps are listed on the right, on the timeline its clips are orange, and the one with the lock is what the person fixed"></a>
</div>

## Start

**[Use it online](https://cutpage.zhangyvjing.com/)** (your files still stay on your computer), or keep it as a file:

1. Download [`cutpage.html`](https://github.com/Vist233/cutpage/releases/latest/download/cutpage.html).
2. Open it in Chrome or Edge on a computer.
3. Drop in your videos.

It also works without the internet (only the speech recogniser has to be downloaded once). Your files never leave your computer.

## Edit together with your AI

1. Click *Open a folder* (Chrome or Edge) and choose the folder with your videos.
2. Start your AI in that folder. Any agent that can read and write files will do: no plug-in and no server.
3. Click *Edit with AI*, copy the text, and give it to your AI.

**You** put clips in order, cut roughly, and say what you want: for the whole video, for one clip, or for one moment (*Note here*). *Keep as is*, *Mute* and *Only between* are fixed: cutpage refuses any step of the AI that breaks them.

**The AI** does the fine work, and you see each change at once. It can
- see the video and the raw files, read what is said with the time of each word, find pauses, scenes and the beat of music;
- cut out slips and repeats, write subtitles from speech, lower the music while you speak, move in on a detail, hide a face or an address, melt one clip into the next;
- check its own work: black pictures, cuts in the middle of a sound, texts nobody can read in time, sound that is too loud.

**You talk in the page.** When the AI has finished or is unsure, it says so beside the video and waits. Answer in a sentence and press Enter; choose a clip first, and it knows what "this" is. A page cannot start a program, so the AI has to be waiting: `HOW.md` tells it to.

**Several AIs at once** can work on one edit, each with its own name, colour and pointer. The page stays yours: they look at the edit without moving your playhead, your playback, your choice or your scrolling, and their changes wait while you drag or type. (Tested with programs that play the AIs, not yet with a real team.)

**A skill for agents** is in [`skill/`](skill/SKILL.md): how to edit well with cutpage, how five agents share one film, and a small program that opens cutpage in Chrome, takes steps over HTTP and films the page. Copy the folder to where your agent keeps its skills, in Claude Code `.claude/skills/cutpage`. With it, an agent that had never seen cutpage made a 48-second film from archive footage.

**Then you judge.** *AI edits* lists every step with its picture. Click one to go there, take it back, or say *Keep*. On the timeline, orange is the AI's work and black is what you fixed.

How it works: the edit is `cutpage.json` in your folder. The AI writes its steps into `cutpage-ai/do.json` and reads the answer from `cutpage-ai/done.json`; `cutpage-ai/HOW.md` explains all 28 tools to it. Keep the tab open, it may be in the background.

An AI that controls your browser can edit without a folder, too: `cutpage.help()` explains everything, `await cutpage.run("cut_out", { ranges: [[2, 4]] })` does a step, and a pointer shows where it works. The same tools are offered through
[WebMCP](https://github.com/webmachinelearning/webmcp) where the browser has it; that standard is still changing.

cutpage itself uploads nothing, and speech is recognised on your computer. What your AI looks at goes to its maker. The online page counts visits with Cloudflare Web Analytics, which sees nothing of your files; the downloaded file has no counter.

## Two films, cut this way

Both edits were filmed from the first click to the export. **[Watch the one-minute film](https://cutpage.zhangyvjing.com/about/)** (the AI's part is sped up).

| | The space station | The Moon, 1971 |
|---|---|---|
| Raw video | 14:57, a walk through the station | 0:47, Apollo 15 drops a hammer and a feather |
| The person decided | upright; end on this window with the Earth; "only the most beautiful moments, cut to the waltz" | this drop stays as it is; move in on his hands here; "cut the pauses, lose no word, Chinese subtitles, soft waltz" |
| The AI did | picked 14 shots, framed them for a phone, put every cut within 0.06 s of a beat | cut the pauses, moved in, translated and timed 16 subtitles, lowered the music under his voice |
| Result | 0:30, after 24 minutes | 0:37, after 14 minutes |

The AI was Claude Opus 5.6 in Claude Code. Other AIs may do better or worse. The hands on the mouse were a script's, so that the camera could run.

## What it does, with or without an AI

- **Cut, trim, reorder, join** clips on a timeline, with pictures and sound waves. Take the blade (B): the picture follows the mouse, and each click cuts there. Q and W delete everything in the clip left or right of the playhead. Undo everything.
- **Cut silences.** One click finds the pauses in a talk or screen recording and removes them. You choose how quiet and how long.
- **Text and subtitles.** Drag text where you want it. Open and save `.srt` and `.vtt`.
- **Picture on top.** Lay a video, photo or logo over the others, drag it into place, resize it.
- **Crop, turn, mirror, fade, colours.** Zoom into a clip, turn a sideways phone video, set brightness, contrast and saturation.
- **Music, photos, your voice.** Put a song under the clips, or record yourself while the video plays.
- **Speed** from a quarter to four times; voices keep their pitch.
- **16:9, 9:16, 1:1, 4:5** with one click. Fill the frame, or show the whole picture on a soft background.
- **It keeps your work.** Close the tab, open the file again, and go on.
- **Export** MP4 in 720p to 4K, at 24 to 60 frames a second. Encoding is done by your own browser, with the graphics card when it can. Or save one picture as PNG.
- **Three themes** (studio light, warm editorial, dark mode; switching back from dark returns to your chosen light theme), plus English and Chinese.

| Key | Does | Key | Does |
|---|---|---|---|
| B | blade: click to cut | A | back to the ordinary mouse |
| Q | delete left of the playhead | W | delete right of the playhead |
| S or Ctrl/⌘ B | split at the playhead | Delete | delete the selected piece |
| Space | play, pause | ← → | one frame (with Shift: one second) |
| ↑ ↓ | to the cut before or after | M | leave a note at this moment |
| + − Z | zoom in, out, show all | Ctrl/⌘ wheel | zoom the timeline |
| D | copy the selected piece | Ctrl/⌘ Z | undo (with Shift: redo) |

Pieces you pull stop at the playhead and at other cuts; hold Alt to pass them.

## Good to know

- **Browsers.** Tested automatically in Chrome and Firefox. Safari is untested. On a phone there is a layout for fingers, tested in Chrome with simulated touch, not on real phones; editing together with an AI needs a computer.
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

MIT licence; the file contains Mediabunny under the [MPL-2.0](https://github.com/Vanilagy/mediabunny/blob/main/LICENSE). Footage in the pictures and films: NASA (Moon), NASA/ESA (space station); music: *The Blue Danube*, U.S. Marine Band; public domain. They have nothing to do with cutpage.
