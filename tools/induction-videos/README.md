# Induction video sources

The 12 clips in `public/induction-videos/` are drawn by these scripts (Python 3 + Pillow + ffmpeg).
Fonts are NOT in the repo: copy `EightiesComeback_VAR-VF.ttf` as `eighties.ttf` and
`Kilimanjaro Sans Extra Tall Round2.otf` as `kili.otf` from the BAINZ DASHBOARD project files into this folder.

- `render.py` – clip 01 (lifting). `python3 render.py frames|video`
- `clips_core.py <name> frames|video` – 02 slips, 03 burns, 04 chemicals, 05 speak up, 06 respect
- `clips_more.py <name> frames|video` – 07 coffee, 08 carrying, 09 customers, 10 knives, 11 hot oil, 12 food safety

`frames` draws check stills to `out/<name>/sheet.png`; `video` writes `clips/<name>.mp4`.
Copy the new mp4 into `public/induction-videos/` and make a poster:
`ffmpeg -ss 1.6 -i clip.mp4 -frames:v 1 -vf scale=540:960 -q:v 4 clip.jpg`
