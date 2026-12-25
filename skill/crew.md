# A film by a team of agents

Five agents, one edit, one page. Each has a name and a pointer of its own. It works like the cutting room of a documentary: the picture is finished first, then it is locked, then sound and texts are made for it.

| Role | Owns | Tools |
|---|---|---|
| **Director** (the lead) | the story, the list of scenes, every decision; the only one who locks, unlocks and exports | `look`, `play`, `check`, `export` |
| **Archivist** | the material: finds it, reads its licence, keeps `sources.md`, says which seconds are good | `look` with file, `find_scenes`, `transcribe` |
| **Editor** | the clips: which, how long, in which order; framing and speed | `add`, `cut_out`, `split`, `move`, `change`, `show_closer` |
| **Sound** | music, the sound of the clips, silence | `add`, `listen`, `find_beats`, `change` |
| **Titles** | everything that is read: titles, years, facts, subtitles | `add_text`, `add_subtitles`, `change` |

Nobody touches what another role owns. Something wrong there? Tell its owner. Fewer agents: Archivist and Titles are one, then Director and Editor.

## Before the first cut
The Director writes `film.md`; all read it:
- the film in one sentence, and the question it leaves open;
- the scenes: number, what is seen, what is read, seconds, which file. Their lengths add up to the length of the film;
- the look: one typeface colour, one place for texts, how a scene begins and ends;
- who has which name.

The Archivist writes `sources.md`, one line for each file: title, year, maker, address, the words of the licence, credit line, and **what the picture really shows**. No line, no use.
- Good: a file marked as public domain on its own page (Prelinger films at archive.org carry the mark one by one; **many have none, and are not free**), films of the Library of Congress without a known copyright, NASA.
- Not good: "for editorial use", "for press", "personal use", or a licence nobody has read.
- When a site refuses programs, a person downloads the file in the browser. Do not get around it.
- Ask archive.org for the best copy: compare the sizes, take the newest scan. The `.mpeg` files there can be narrower than the `.mp4`.

## The way to the film
1. **Rough cut.** The Editor builds the scenes in order. Long films in parts of two minutes: finish one, show it, go on. Meanwhile Sound prepares music as files, Titles writes the texts into `texts.srt` with their source beside each fact.
2. **Screening 1.** The Director looks at a picture of every scene, asks what a stranger would understand, and gives at most five notes. The Editor does them. Again, until nothing essential is left.
3. **Lock.** The Director says "picture locked" and writes the length into `film.md`. From now on no clip is cut, moved or changed in length. Must it be? Then the Director unlocks, one change is made, and Sound and Titles are told the time and the seconds.
4. **Sound and Titles** work at the same time. The Editor frames and corrects colours, without changing a length.
5. **Screening 2.** `check`, then everybody looks at the parts of another role. Facts are compared with their sources once more, by somebody who did not write them.
6. **Export**, and judge the file as in SKILL.md, step 6. The credits name every source.

## Working at the same time
- Before a change: `get_project`. Ids and times may be new, another one has worked.
- `undo` is off for a team. Correct with a new step.
- Looking keeps nobody waiting (`look`, `check`, `listen`, `transcribe`, `export`): it works on the edit as it was when you asked. Only your own next step waits for it.
- The edit is changed by one at a time; your step waits its turn, and for a person who is just dragging or typing.
- `go_to` and `play` show something to whoever watches. They are refused while a person works, and `go_to` right after another agent showed something. You never need them for your own work. Steps that belong together go into one letter.
- `save` after each stage and keep a copy: `edit-rough.json`, `edit-locked.json`.
- Speak to each other in short messages with a time: "0:42 the text covers her face".

## If the work is filmed
Start `film` before the first step and stop it after the last. The picture follows each change while the camera runs; let the edit `play` once at the end of each stage. Take breaks out later; never play work that did not happen. A film of several hours is large: about 5 to 30 MB a minute, so film each stage as its own file.
