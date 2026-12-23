# Changelog

## 1.1.5

- With the Animations switch off, the last small movements stop too, such as the knob of a switch. Running work still pulses.
- On a phone, buttons and filters are as big as they were meant to be, and no longer look as if the mouse is on them.
- "No libraries scanned yet" goes away as soon as the libraries are back.

## 1.1.4

- Taking a series out of the queue says so when it did not work, instead of saying it is out.
- "7 days" and "30 days" on the overview count back from today, not from the last day with an encode.

## 1.1.3

- The designer's full effects are back: series, libraries and figures rise and tilt with light following the mouse, rows light up and slide, buttons and links lift, and a soft light lies behind the page. It drifts only while something is encoding.
- Something that rises under the mouse no longer jumps when the mouse is on its edge.
- No lightened purple any more: running work and icons are orange on dark and purple on light.
- The theme menu has an Animations switch. With less movement, running work still pulses.
- Wide screens show more.

## 1.1.2

- The colours are those of the original logo and our designer's files. Buttons are raised, pills and tiles light up under the mouse, the header is glass, and the logo is the original one. Panels and tables stay still, so the running work is what moves.

## 1.1.1

- Every colour comes from the company palette again; the header is violet in the Kompas themes.
- Running work moves: the running jobs glow and turn, light runs through their bars and along the header. A job that shows no sign of work for two minutes, a pause or a lost connection stands still, and the page says so.

## 1.1.0

- New look for both pages: one header, fewer words, filter chips with counts, and four themes (Light, Dark, Kompas light, Kompas dark) or follow the device. The themes are the same files as on the main site, so the pages match. The old System, Dark, Light and Grey choice is replaced.
- No hidden limits: the queue lists every series (it stopped at 200) and the biggest savings on the overview open in full.
- `python3 tests/ui/demo.py` runs the page with made-up data, for screenshots and UI checks.

## 1.0.1 (2026-11-22)

- Damaged originals are no longer re-encoded. Since 2026-11-07 a copy that came out shorter than the file says was kept with the note "the original is cut off ... the copy has all of it". Those originals were partial downloads: video that stops before the audio, or holes with no video for seconds to minutes. The copy carried the same damage, played as cut video with the audio out of step, and Finalize then deleted the only original. Now every original's video packets are read before encoding (a few seconds, no decoding), and one with a hole longer than 2 s, or video that ends more than 2 s before the length the file states, is skipped with "the original looks damaged (...); it is left as it is, re-download it".
- The AV1 copy is checked against the original's packets as well: fewer frames, an earlier end or new holes fail the file (after one try with the CPU decoder when the GPU decoded it), so a copy whose picture has drifted from its copied audio is never staged.

## 1.0.0 (2026-11-14)

- Files only measured (in Report mode, or in Manual mode while their series was not ticked) were never encoded after switching to Automatic: they stayed "measured", counted neither as done nor as waiting, and the queue looked empty while there was work left (893 files on the first big library). They now go back in the queue by themselves in Automatic, and in Manual as soon as their series is ticked.
- Retry for skipped files: one file, "Retry skipped" for a series, or in bulk. Skips from the quality search, damaged reads and older reasons are tried again with today's settings and fixes; files that are already AV1, Dolby Vision 5, or that a setting still leaves out (codec, resolution, HDR) stay skipped and say why. Retried files go first in the queue.
- Bulk bar above the series list: tick series (or none, for every series the filter shows) and Confirm ready, Finalize (asks first), Retry failed, Retry skipped, Encode (Manual) or Up next in one click, with the number of files each button touches. "Select all shown" ticks the whole filtered list. New `/api/bulk`.
- Hardware detection: `RX_ENCODER=auto` (new default) finds the GPUs the container can see (render nodes and their PCI vendor, NVIDIA devices), runs a one-second AV1 test encode on each candidate (Intel Quick Sync, VA-API, NVENC) and falls back to the CPU (SVT-AV1). The VA-API driver follows the card (iHD for Intel, radeonsi for AMD; `RX_LIBVA_DRIVER` overrides) and Mesa's VA-API driver is in the image for AMD. The encoder can be chosen on the Settings screen; About shows what was found.
- Themes: System, Dark, Light (Kreative Kompas) and Grey (a plain neutral light theme), chosen per browser in the header. The overview charts follow the theme.
- Easier deploy: one compose file with comments for one or several media folders, `RX_BUILD_CONTEXT` to build straight from git without cloning, and an override example for Intel/AMD, NVIDIA and a reverse proxy without host-specific values. README rewritten for 1.0: what it does, the ffmpeg pipeline per encoder, hardware, encodes at once, settings, customising the page.

## 0.2.0 (2026-11-14)

- Progress per library: every library (and all of them together) shows how many files are re-encoded out of the total, as a percentage and a count, with one bar split into finalized, waiting for Confirm/Finalize, measured only, skipped and failed, and what the re-encoded files saved (before → after). A new first tile shows the same for the whole collection. `/api/libraries` carries `reencoded`, `reencoded_pct`, `reencoded_before_bytes`, `reencoded_after_bytes` and `saved_bytes` per library.
- Paused is unmistakable: the header button turns into an amber "Resume" (with a play icon), the run state next to it turns amber ("Paused · 2 frozen"), an amber banner with its own Resume button says what pausing did, the header line, running jobs and their bars turn amber, and the tab title starts with "⏸ Paused". Running shows a green "Encoding · N", nothing to do a grey "Idle", no answer a red "Offline". Pause/Resume works from the overview page too, and the button changes at once (it is put back if the service refuses).
- New look: one app bar on both pages (Library / Overview tabs, mode, run state, Pause/Resume, Settings), compact tiles with colour edges, the "Encodes at once" box moved into "Encoding now", calmer cards in dark and light.
- More on the Settings screen, in groups (General, Quality, What gets re-encoded, Hardware and storage): samples per file, sample length, full searches per series, source codecs, largest resolution, decode on the GPU, score quality on the GPU, and the space for copies waiting for confirm. Unticking a codec or lowering the resolution skips the files of it that wait at once; ticking it back starts a scan that brings them back. "About this install" shows version, encoder, device, where quality is scored and the libraries.
- Version 0.2.0 (`/api/status` has `version`). New screenshots in `docs/screenshots` from demo data.

- Files that kept failing after Retry: the 16 left were looked at one by one. Most originals are damaged, and now get handled:
  - A container that states the wrong length (Black Clover / SPY x FAMILY episodes say 3600 s for 24 min, JUJUTSU KAISEN 2736 s): the video stream's own length is used, so the quality samples land inside the video. A sample start with no readable video moves earlier instead of giving an empty reference ("Error opening input file sN-ref.mkv: End of file").
  - Cut-off downloads (BEASTARS, Hokuto no Ken, Jack-of-All-Trades, Yozakura Family, Dark Summoner, Love Potion witch): the header promises more than the file has. When the original has no video after the copy's end, the copy holds all there is: it is kept for Compare with a note instead of failing with "bad duration".
  - A subtitle stream ffmpeg does not know (codec "none", Go! Go! Loser Ranger!) is left out instead of failing the encode. A `.ts` original gets a Matroska copy (MPEG-TS cannot hold AV1; The Wretched).

- Retry really redoes a file: a retried file is next in the queue (it used to wait behind every pending file of every series before it, which could be days), unless its series is paused.
- Fixed the causes that made retried files fail again: a non-UTF-8 byte in ffmpeg's messages killed the reader of its output, so ffmpeg died half-way (AV1 copies seconds short, broken samples); ffprobe output with such bytes made a file unreadable. Full encodes of AVI/WMV get `-fflags +genpts` (the "0 s long" Knights of the Zodiac copies). A copy from the GPU decode that comes out shorter than the original is encoded again with the CPU decode before it counts as failed. A broken quick quality check falls back to a full search instead of failing the file. Names too long for the disk ("File name too long" on multi-episode files) are shortened in `.reencoder/` with a hash.
- Already small files are no longer skipped ("bitrate already low"): they are searched at a near-lossless target (VMAF 97, or the target when that is higher) and kept only when the AV1 copy is smaller. The next scan puts the files skipped for this back in the queue.
- Finalize on a file listed as confirmed whose kept original is already gone no longer fails with "expected 'confirmed', got 'none'": at start-up and before every confirm/undo/finalize/discard the list is checked against the disk. The AV1 copy in place and no original: it counts as finalized. The original in place and no copy: back in the queue. A missing library folder is never judged.

- GPU VMAF: the A580 also decodes the AV1 test encode (QSV) before scoring it; identical scores, ~20% less CPU per check.

- VMAF on the Intel GPU: built on the `kk-vmafx` base image (`RX_BASE_IMAGE=kk-vmafx:local`), quality checks are scored with VMAFx's libvmaf_sycl on the A580. It scores every frame (more exact than the CPU's every 4th) with bit-identical results to the CPU scoring every frame, for less CPU than the CPU's every 4th. The first GPU score of each start is checked against the CPU on the same sample; on a mismatch or a GPU error it stays on the CPU. Videos below 720p stay on the CPU (the GPU path cost more CPU there). Measured on 1080p episodes: same chosen quality and ratio, about 20% less CPU and faster. The status line under "Encoding now" says where checks are scored.

- About 2.5x less CPU per quality search with the same result: the lossless reference of each sample (written once, read by every trial encode and VMAF run) is Ut Video for 8-bit sources and FFV Huffyuv for 10-bit ones instead of ffv1, which was slow to write and to read. Checked on real episodes: every trial score, the chosen quality and the size ratio came out identical; CPU per file 1442 -> 621 s (8-bit 1080p H.264) and 1702 -> 632 s (10-bit 1080p HEVC). libvmaf itself still runs on the CPU.

- Pause really pauses: the encodes and quality checks already running are frozen (SIGSTOP, no CPU or GPU work) and carry on where they were on resume; before, pause only kept new files from starting while running encodes went on for hours. A restart while paused stays paused.
- New filters: "Ready to finalize" (confirmed files whose originals are still kept, with what Finalize frees per series and in total) and "Failed" (series with failed files; the reason per file in plain words, the full ffmpeg message one tap away, Retry per file or for the whole series). "Ready to confirm" now lists every series with files waiting, also when it has other states.
- The chosen filter is remembered, and the series you opened stays in the list until you change the filter: after "Confirm all ready" and closing the window (also by clicking outside it) the series no longer vanishes from "Ready to confirm". Opening a series from a filter scrolls to its first failed, confirmed or ready file.
- AVI files whose packets have no timestamps no longer fail at the sample cut (`-fflags +genpts`). "bad duration" says both lengths. Failure messages keep whole lines (a line cut in half read as the reason).
- The server stays quiet when a browser hangs up during a poll.

- 4K quality checks are scored at 1080p: two 4K VMAF checks at full size needed 1.4-1.7 GB each and were killed at the container's 3 GB limit (Monarch S01E01/E02). Failed files show the reason (first error line) instead of ffmpeg's last progress line.
- Deploy with `docker-compose.yml` and `.env` only: the compose file works on its own (report mode on ./media, port 127.0.0.1:8080), every setting and host path is an env var with a default (`.env.example`), and GPU and proxy network go in `docker-compose.override.example.yml`. The media owner (`RX_UID`/`RX_GID`) is a build arg and the render group is added with `group_add` (`RX_RENDER_GID`) instead of a hardcoded 993. ffmpeg is pinned to BtbN's 2026-09-30 month-end build (8.1.3) and checked by sha256. `docker-compose.example.yml` is gone.
- Skips explained: every skipped or failed file shows why under its status (also on phones), with the measured numbers when the quality search decided ("at VMAF 95 the AV1 copy would be 93% of the original size; the size limit is 90%"). Failures keep the real ffmpeg error instead of libva start-up lines; a killed ffmpeg says it most likely ran out of memory.
- Any real saving counts: size limit default 95% (was 80%), up to 99% on the Settings screen. The full-file check no longer throws away an encode whose samples passed: the whole file only has to come out smaller (audio is copied, so it shrinks by less than the video). Changing the target or size limit measures the files skipped as "too big" again; files skipped because of a setting (HDR, codecs, height, bitrate) are looked at again by the next scan.
- Finalize says what it really frees: the size of the kept originals, plus the saving against before re-encoding. "Finalize all" asks once and does the whole series in one call.
- Faster page: the web server runs at normal priority and only ffmpeg runs at nice 19; every ffmpeg gets a thread cap (`RX_FFMPEG_THREADS`, default 2) instead of one thread per host CPU, which kept the 4-CPU container throttled and ran it out of memory; the scheduler sleeps until a job ends instead of asking the database 20 times a second; the series summary is computed once per change instead of three times per poll.
- HDR: "Skip HDR videos" is on the Settings screen. Turned off, HDR10 and HLG files are re-encoded and stay HDR (colour tags kept, a copy that lost them is never kept), Dolby Vision drops to its HDR10 picture, profile 5 is always skipped, and the Compare frames of HDR files are tone-mapped instead of washed out.
- The Rescan button on a single series works again (it called a method that did not exist).
- No more crash in the progress line when ffmpeg reports N/A at the start of an encode (46 tracebacks a day in the log).

- Queue panel: see which series are encoded or measured next, drag to reorder (mouse or finger), ↑ to send one to the front, ✕ to take it out, and put it back from "Taken out". Every panel on both pages folds from its heading and then shows its numbers in one line; remembered per browser.
- Queue rows in the style of the CI queue page (circled number, library and action chips, accent edge on the next one); every library card and list row has a coloured edge for its state (done, ready to confirm, partly done, queued, running, skipped). Reordering only changes the group you moved in. "Encoding next" and "Measuring next" fold on their own too.
- "Up next" on a series card now says what it did: a note ("… is now first to encode" or "to measure" for a series not ticked for encoding) with a link to the queue, and the row flashes where it landed. The card itself keeps its place, since cards sort by name. Hovering the button no longer turns its text plum on dark.
- The series window starts fresh every time: no comparison or file list left over from the series opened before. Done files keep a Compare button (their frames are kept).

## 0.1.0 (2026-10-19)

First release: VMAF-searched AV1 re-encoding (QSV with a full-GPU path, VAAPI, NVENC, SVT-AV1), report / manual / stage
modes, staged copies with compare, confirm, undo and finalize, encoding_report.json per series, library and overview
pages that work on phones, every setting in docker-compose.example.yml.
