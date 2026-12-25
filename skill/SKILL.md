---
name: cutpage
description: Edit a video in cutpage, a video editor in one HTML file - alone, together with a person who watches, or as a team of agents that work on one film at the same time. Use when asked to cut, shorten, subtitle or finish a video, to make a film from archive footage, or to film agents at work in cutpage.
---

# cutpage

cutpage runs in Chrome and cuts real video files there. You give it steps ("cut out 2 to 4 s"), it does them on screen with a pointer that carries your name. Nothing is uploaded.

## Connect: choose one way

**A person is there and has opened a folder in cutpage.** Go to that folder and read `cutpage-ai/HOW.md`. It has everything: steps go into `cutpage-ai/do.json`, answers come in `cutpage-ai/done.json`. When you are done, stay with `wait_for_person`.

**Nobody is there, or you are a team, or the work is to be filmed.** Start the studio (needs Node 22, Chrome, ffmpeg) and leave it running:

```sh
npm install playwright-core
node studio.mjs FOLDER &                                                         # opens cutpage; add --show to see the window
curl -s 'localhost:4142/run?as=Mia' -d '{"tool": "get_project"}'                 # a step; as= is your name
curl -s 'localhost:4142/run?as=Mia' -d '{"steps": [{"tool": "split", "input": {"time": 4}}, {"tool": "look", "input": {"count": 9}}]}'
curl -s 'localhost:4142/files?as=Mia' -d '["a.mp4", "title.png"]'                # opens files of FOLDER in the editor; `add` puts parts of them onto the timeline
curl -s localhost:4142/film -d '{"to": "work.mp4"}'                              # films the page; {"stop": true} ends it
curl -s 'localhost:4142/save?as=Mia'                                             # writes the edit to edit.json
curl -s localhost:4142/stop -d '{}'
```

`FOLDER/TOOLS.md`, written at the start, lists all tools with their fields; `cutpage.run(name, input)` there is a step here. Pictures from `look` are saved; their path comes back: **open them**, you cannot edit what you have not seen. An export lands in FOLDER.
No two studios on one folder.

**Slow steps.** `transcribe` took a third of the length of the film on 8 cloud cores; your own next steps wait for it, those of others do not; `export` about as long as the video. Start such a `curl` in the background with its answer in a file, one step at a time, and do not send it again: it goes on even when your `curl` has given up. `/picture` shows how far it is.

## Work in this order

1. **Know the material.** `look` with `file` (12 to 20 pictures), `find_scenes`, `transcribe` when somebody speaks. Write down for each file which seconds are good and what is in them.
2. **Cut**: `add` the good parts in order with start and end, or `cut_out` the bad ones. Then `look` at the whole.
3. **Then** speed and framing, **then** music and sound, **then** texts. Texts and music do not move when a clip is cut, so cutting later costs the work twice.
4. **Check**: `check`, then `look` at every place it names, then at each cut: 0.1 s before and after. Correct with new steps.
5. **Export** at 1080 with a `name`, then finish the sound outside: about -16 LUFS, and AAC, because Chrome on Linux writes Opus:
   `ffmpeg -i film.mp4 -c:v copy -af loudnorm=I=-16:TP=-1.5 -ar 48000 -c:a aac -b:a 192k film-final.mp4`
6. **Judge the file, not the page:** a picture every few seconds, loudness, silences (`ffmpeg -i film-final.mp4 -af ebur128=peak=true,silencedetect=n=-45dB:d=1 -vn -f null -`).

A video file can go to the track `music`, too: that way its sound alone lies under other pictures.
What cutpage has no tool for (title cards, maps, a sound effect, a loudness correction of the whole), make as a file with your own programs and bring it in.

## Traps, each of them paid for

- Archive films often have a title at the front, black at the end, and burnt-in edges. Look at the first and the last 10 seconds before you use them.
- Old films are 4:3. Do not stretch. `fit: "cover"` cuts the heads off: look, then move the frame with `y`.
- A subtitle needs about 15 letters a second, a Chinese one 6. Two texts at once are one too many.
- `transcribe` gets names and numbers wrong, on poor sound it invents or repeats whole sentences, and its times can be a second off. Compare with `listen` and with what you see. Transcribe the finished edit once more: it finds stray words at the cuts.
- White letters on white paper or lamps cannot be read: look at each text alone (`look` with one time), and use `style: "box"` where it is bright. Texts can also stand in the black bars beside a 4:3 picture.
- A cut in the middle of a word is heard at once. Compare with `listen`.
- `find_scenes` takes flicker (reels, lamps) for cuts.
- After an error, read it: it says what to do instead. Do not send the same step again.

**A team:** read [crew.md](crew.md) before anything else.
