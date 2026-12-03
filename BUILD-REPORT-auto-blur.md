# Build report: auto-blur private information (wave 13, F-07 and LT-05)

Branch `feat/wave13` in `/home/user/wt-w13`. Design: [`docs/design/auto-blur.md`](docs/design/auto-blur.md)
(§0 holds the owner's decisions, §16 the files and parts, §17 the tests, §19 what the first version
taught). The branch starts at `d92ce61` (every wave through wave 12 at `37f9355`, plus the design and its
evidence), then the contracts step, the five parts merged in the design's order (P1, P3, P2, P4, P5),
the integration step, the rounds of fixes after it, and the final verification (`fix/bleep-speed`
merged, then every check run on the final tree, 0fb0616, 24 November 2026). An independent review of
that tree followed: its fixes, four checks of them, the two rules whose fixes the checks kept finding
fault with rebuilt on corpora of every case, five more rounds of checks and fixes with the owner's three
decisions of 2 December 2026, and every check run again on ee5daa4 on 3 December, followed the same day by
the one code change since, the text reader's download pointed at Qbexel's new mirror (*The independent
review and what followed*; *Sizes*, *What is left* and *What needs a person* are brought up to the head).
"The final verification" always means 0fb0616's. This is a rebuild: a first build of an earlier version of
the design was finished and reviewed, then lost before it was pushed; this one was written against the
design that folds in what that build learned.

## What was built

Find and hide private information on the screen and in what is said, on this PC, with solid covers that
every output draws (F-07, LT-05). In the parts' words, shortened:

* **Contracts** (§16.0): the data model (`Project.covers`, `Project.privacy`, paths of keys "t x y w h"
  with union keys between analysed frames), readers and writers that never shrink a box, the legacy
  `~cover:` shapes an older Flown draws, the drawing core (`coverScreen` after the crop and grade, again
  on the output), `privateView` for every text that leaves Flown, the seams of every output path of §9,
  the catalogues' `privacy` namespace, `guard-delta.mjs`, `make-track-fixtures.mjs`, and the equivalence
  guard (test 20) committed alone first, its digests never regenerated.
* **P1, covers in the editor** (§16.1): the Shapes tab's *Private info* section and *Cover* tool, the
  Cover section (box, times, colour chips, *Follow what is under it*, *Cover this text everywhere*, Keep
  covered and Uncover), the Covers row (group bars, roving focus, one undo step a drag), the preview's
  handles, Peek and its magnified view, Listen, the note under blur and pixelate with *Turn into a
  cover*, multi-select and group edit of covers, filmstrip fills, and the guide's blur buttons adding
  covers coloured from the step's own shot frame (decision 12).
* **P3, the text rules** (§16.3): emails, keys and tokens (36 strong rules), secrets in links, strong
  labels, passwords and codes, cards, IBANs, phones (vendored libphonenumber-js 1.13.16), IDs, QR codes,
  names (vendored double-metaphone 2.0.1), rows, PEM blocks and recovery grids, and secrets said aloud
  (digit runs across sentences and captions). 203 vectors; on the evaluation set 233 of 233 found.
* **P2, the reader** (§16.2): `ssw-ocr` (Rust, tract, PP-OCRv6 tiny and small), models hashed before
  parsing, reads seeking to the key frame, tiles and chunks, the careful-long pass, the look pass,
  follow sessions, QR decoding, crash guards (panic hook, `SetErrorMode`, `WerSetFlags`, a job object);
  main's download through `downloadPinned` and one shared reader state; packaging, notices, the
  installer's WER value.
* **P4, the scan** (§16.4): the look data and read plan, the walks that follow found text (forward and
  backward, lost areas, speed guide, zoom candidates, re-anchoring, evidence of absence, the typing rule),
  pop-up notifications, found covers merged with the user's, the rules in a worker, Find's channels, Follow
  and *Cover this text everywhere* on the one helper, copies.
* **P5, panel, Review, export notes, Polish and Settings** (§16.5): Review's private rows (Check first,
  places as parts, Peek, Listen, Peek while reviewing with V, Keep all and Uncover all of a kind, Done
  reviewing), the Find dialog and its regions dialog, the progress and result lines, leaving during
  Find, the export dialog's note (Wait for Find, Stop Find and export, Bring them over), the copies
  offer, Polish's row, Settings › Private info, and the notes in the transcription, translation, guide and
  publishing flows.

### What integration found and fixed

Each fix is its own commit with a unit test that fails without it (checked by putting the old code back):

1. **Every Find blacked out the video.** The scan opened a backward follow session as `from > to`; the
   helper only takes `[from, to]` with `to ≥ from` and answered `bad-command`; the scan swallowed the
   error and covered every hit as a lost area from its read to the end, its box grown over the whole
   scrolled page (13 of 77 covers were the whole frame for the whole minute). The first A1 run passed
   only because everything was covered; A1 and A16 now also check that the covers hide at most a quarter
   of a frame on average. Fixed in `scan.ts` (55196fd).
2. **Text scrolled off the screen stayed covered to the end.** A forward walk had no rule for its text
   leaving the frame (the backward walk has its mirror); the lost area became the whole page and a
   template search over a page of text always finds a part above the absence score. Fixed in `paths.ts`
   (62bbb8e).
3. **A fast scroll that brought text in was taken for a page change.** Going back, the cover started
   after the scroll, with the text on screen for the frames before. A change the look pass saw as a move
   is now a move (fecb3a0).
4. **A scrolled text showed for one frame as it left the screen.** The frame where it stopped matching
   (cut at the edge) was given the box held before it, as for a fading glyph; now the lost area holds
   it when its region moved (3d64b0b).
5. **The guide's *Blur an area…* and every new cover took Dark, never the colour around the text**: the
   hidden video was read without `crossOrigin` (a tainted canvas, ef23af6), and was sought before its
   metadata, which a browser takes as a start position with no seek (57f8f11).
6. **Review's private rows squeezed their title into a column one letter wide** (the row did not wrap
   its info and action lines, e3d492d).
7. **A test hook for the reader's download** (A9): `SSW_READER_BASE_URL`, read only by an unpackaged
   app, as the speech models' hook is (4d385a4).


### After integration: the rounds that finished it

Integration left 17 of `auto-blur.e2e.cjs`'s cases failing and nine items in *What is left*. Rounds of
fixes followed on this branch. Each cause was reproduced and traced before it was fixed (the helper's
protocol log, the walks' debug logs, the look pass's move scores, frame dumps, headless Finds against
the truth files); each fix has a unit or Rust test seen to fail with the old code put back; each changed
rule was written into the design in its commit, §0 unchanged. The numbers are A16's and A1's own lines:
the share of a frame the covers hide on average (the blackout check allows 25%) and the item-frames
covered.

1. **The blackout** (ae38d39 to 3a6e3e2). Six causes. A backward follow session over one instant
   `[t, t]` decoded nothing (the helper answered `frames: 0`, then `error: video`) and the scan turned
   the error into whole-frame covers to the end; at each 0.5 s piece edge a newer frame stood in for the
   one asked, so backward walks froze while the text scrolled on (helper; R23, R24). The look pass
   reported a move only for regions 12 tiles wide or more, and A16's lists are 10-11 (R25: 4 wide and 6
   tall), and a list repeating each secret every 12 rows lost every walk over its column to a copy that
   tied with the text. At each page cut the look pass reports a fake move (0.06-0.45, against 0.75-1.0
   for real scrolls) that ended or started walks by chance, and on a page of other text the absence
   search always found something at 0.5, so a lost cover never ended: a weak move is now only a
   candidate, and a text is gone only with no part at 0.5 where its own motion puts it and nowhere else
   in its region a clear match or a part at 0.85; walks ask where the text's own motion and its region's
   move put it before any copy. The renderer merged covers of one text whose boxes overlapped at any
   moment into one box over every row between (now only when they overlap throughout the time they
   share). *Cover this text everywhere* searched for the cover's text with the word beside it, which the
   read's margin took in (now only the characters inside the box). The sixth was the round's own first
   rules, which took a text partly under a tooltip for gone and placed a scroll of more than a line a
   frame on a similar line above (e02ffdb, 3a6e3e2; no A1 item-frame covered before is uncovered after).
   A13 went from 51.1% to 19.3% and passed, toasts from 100% to 2.7%, A1 from 17.0% to 11.1% (20,187 to
   20,293 of 20,495 item-frames).
2. **Covers late on scroll-ins** (29747f2 to 7450c6a). A strip scrolling in at the frame's edge is under
   the 6 tiles the look pass needs for a move and its text is cut, so a backward walk took it for a page
   change and started 1-2 frames late: the walker's own motion is now its region's move or the speed
   guide, and the union is held while the box is partly out. The first move after still frames was
   spread over them (3.6 px a frame instead of 36); a text cut at the edge was placed by a false zoom
   140 px away (a text leaving the frame is no longer tried at other scales or copies); a burst the
   recording ends in is read at its last source frame. Two fixture points: the tracking set planted its
   passwords with no label line, which §6.7 and decision 2 never find (0f14105 adds the label; the set's
   e2e cache is now keyed by its generator), and the end-to-end Finds add the GB and BD phone regions the
   evaluation truth was scored with (e38d3df; see *Confirmed by the lead* under *What is left*). A18's export
   was judged by one colour a box and failed where a white lost area had a dark cover drawn over part of it,
   with nothing showing: it is now judged pixel by pixel against the colours of the covers drawn there
   (7450c6a). A1 went to 20,495 of 20,495 at 8.6% and passed, A13 to 13.3%; A18, A20, select-text, window-drag
   and list-scroll passed.
3. **The typed key and silent walk failures** (7ae6374 to fc7c095). Typing the key and deleting it was one
   burst, read once after the deletion through an area that cut the label (it read `CCESS_KEY=Q`): a
   burst on one line that then changes in place is now also read where it showed the most, over its line
   from the frame's left edge. The cover then ended a frame early, because the forward hold for text
   deleted in place needed a typing hint (now the backward rule's mirror). type-key went from 0 to 118 of
   118. A walk that fails now logs its error's kind (never its text) and Find's result says how many
   items were not followed (`privacy.run.notFollowed`); the helpers readerHelper and the scan duplicated
   live in `helperUse.ts`.
4. **The UI items** (`feat/w13-fx`, merged at 53272ca). *Translate again* was enabled only when the spoken
   text changed, so captions masked after Find could never be translated again (A7's driver had pressed
   the *Add a language* form's Translate and seeded its Spanish track with a hash that made it look out of
   date, which hid it). The magnified view draws the frame at the playhead, and K and Delete moved rows
   without seeking (A21; `peekStill` now holds the playhead inside the selected row). The publishing pack
   sent the project's name, which *Use as the recording's name* takes from the pack's title, unmasked in
   the share post, the description file and a browser frame's title bar. The copies offer and the export
   note now have the editor's saver write the project before main reads it; *Cover this text everywhere*
   shows Find's estimate (since the review's [27], only when the run will read the video) and its places are
   suggestions in one Review row; the Covers row and the Cover section stand where §2.2-2.3 say; the Private
   info section shows Find's result line. A7 and A21 passed.
5. **Page changes, zoom, sticky headers, toasts and display scale** (ea16410 to a8dbddd). A region's move
   jumped between alias shifts from frame to frame, and the edges of the region a text moves with were
   not frame edges, so a row scrolled under a sticky header stayed lost over its column. Zoom was tried
   at four scales about the region's centre (now one zoom per region over a fine grid of scales and
   anchors, taken only when half its walkers agree). Backward follow pieces decoded to the end of the
   file, so a Find of an evaluation set ran over 20 minutes (R26). The opening frame was never read. Six
   §6.10 rules missed items at 150% and 200%, and a line cut at a tile seam left a 5-8 px gap over the
   4 px join limit; after a page change only a line holding all of a text now keeps its whole-page area,
   and a text of 1-3 characters is held only by a line that is the text. Notices were judged by changes
   not their own. Three fixture points, every planted item kept: the evaluation pages were held 0.5 s,
   under §2.9's and §5.4 point 6's limit, so the budget's thinning merged their reads and most pages were
   never read (now 6 s, fd616dd); the toasts were 652 px panels living 1.15 s (now 2.8 s toasts,
   6fd8915); flick-scroll's rows were only carried past, never still (now three flicks with 5.2 s stops,
   a8dbddd). The coverage check measures a wrapped item's ink over each of its own rectangles rather than
   its union box, which takes in other words (e9ff05c, threshold unchanged). The held-out set went from
   71.1% to 16.1%, 150% from 58.7% to 13.6% and 200% from 54.5% to 7.5%, each with every item-frame
   covered; flick-scroll from 1,062 of 1,565 to 13,889 of 13,889 item-frames; toasts from 360 of 498 to
   928 of 928; browser-zoom and sticky-header from the blackout (27.9%) to every item-frame.
6. **Find's speed** (a5447ce to b99040c). A follow session decoded every frame (backward, 108 half-second
   pieces each decoding again from the key frame before it; forward, every frame), each with its
   gradient, and the careful passes queued behind the reads on one worker. Sessions now seek over frames
   not asked and work out a gradient only when asked (R27-R30), a careful worker re-reads beside the next
   read (R31), and a backward session keeps only its piece (R32). A1's Find went from 345 s at
   integration (50-56 s after round 5) to 27-28 s, within §5.11's band converted to this machine (§5.11
   records the profile); the evaluation sets from 229, 425 and 595 s to 125-130, 252-266 and 350-358 s.
7. **The design reconciled with the build** (d2ae212 to 901ef8f): see *What is left* item 8. With it,
   Find's progress and result lines show in one place at a time (A10 had met two live result lines once
   the section gained one), the section offers *Also cover the copies* with its result line (§2.12),
   A2d's WebCodecs route is proven by each output's fill where the secrets are (69f6d65), A16 prints
   fractional plan units, and A17's guard runs without the file's `SSW_OCR_` variables.
8. **The final verification** (6bda8d2, recorded in this report by ae2945f and 0fb0616). `fix/bleep-speed`
   merged: the known `bleepBangla` timeout is gone (`isSwearWord` and `bleepKey` give the same results faster;
   this wave had then changed only the masking functions of `cleanup.ts`, so both sides are kept as written;
   the review's [22] has since changed its `tidyCaptions` too, 407db6d), its spellings
   test taking 0.6 s against its 5 s limit. Then every check on the final tree, below under *Tests*.

## The owner's answers as applied (§0)

Decisions 1-12 were accepted on 17 November 2026 and are built as decided, with one exception: on the stack
corpus' made recordings without a toast, notices over no toast come more often than decision 8's one false hit
per 10 minutes for several kinds of recording (*Known limits*). Two of them rose with the rounds: K12, a
picture-in-picture video whose motion reaches its window's right edge, which the owner accepted on 2 December
2026 (*The owner's decisions of 2 December 2026*), and a pop-up kept open in the corner while the page
scrolls, stated after the regression check. The others, among them busy pages with a chat widget or a tray
flyout in the corner, taskbar icons flickering under the toasts' column and a picture-in-picture window
closing in the corner, are above it at 0fb0616 and at every version measured since. Questions 13-19
(`owner-answers.md` in the build's scratch folder, read again before the work on 17 and 18):

| Question | Answer | As built |
|---|---|---|
| 13 Home thumbnails and the crop | (a) draw the thumbnail through the crop | Home's thumbnail fills the covers and blur and pixelate shapes at its time and is drawn through the crop (A5) |
| 14 Windows Error Reporting exclusion | (a) the installer writes `ssw-ocr.exe = 1` under `ExcludedApplications`, HKLM for all users, HKCU for one user, removed on uninstall | `build/installer.nsh` (P2); the helper also sets `WerSetFlags(NOHEAP)` and ends without a report on an unhandled exception |
| 15 Invented secrets in the repository | keep them gzip-compressed | the evaluation set's truth and reads are `.json.gz` (contracts) |
| 16 Careful pass | careful-long | `READER_ID` `pp-ocrv6-tiny+small-careful-long`; P3's `needsCareful`, P2's `careful` command |
| 17 The three English texts that promised blur hides everything | (a) change them, in one commit of their own at integration, before the English guard is re-recorded | changed in a commit of its own (314fc1d) with §0's exact words: the Blur and Pixelate tooltips and the Animation note; the shape table's English data and its scanner entry follow; `autoBlurCatalogues` pins the three new texts and every other English message at 37f9355. `guard-delta` ran on the merged tree before it (only additions) and after it (only additions, and the Blur tooltip's change); the baseline was then re-recorded |
| 18 Crop or muted part as hiding | (b) not hiding | `hidesSomething` counts covers, blur and pixelate shapes and bleeps only (`CROP_HIDES` false); test 25, A4 |
| 19 Where decision 7's texts are masked | (a) `privateView` | masked where they leave Flown or are drawn; the stored text stays as written (A7) |

## The first version's 37 findings and 6 items left undone

The first build's independent review confirmed 37 findings (and refuted 3). The design's §19.1 says how
this version prevents each; the table adds what checked it in this build. Unit tests are §17.1's numbers
(each its own test, each seen to fail without its rule's code by the part that wrote it); A-numbers are
`tests/e2e/auto-blur.e2e.cjs`.

| Finding | What went wrong in the first build | Prevented now by | Checked by |
|---|---|---|---|
| 3 | A cover lagged one move behind before the first read when following backward | the backward walk uses the move between f and the next analysed frame; union keys between analysed frames (`stepKeys`) | tests 146, 186, 187, 229; A1, A16 every source frame. Integration found two more ways a backward walk could start late or end early on real data and fixed them (below) |
| 4 | A diagonal lost area was drawn as a one-axis band | `lostBox`: the 2-D union of the box, every candidate and every changed region | tests 142, 230; A16 `window-drag` |
| 5 | Stacked toasts | `notices.ts`: each notice and the stack's union | test 149; A16 `toasts` |
| 6 | Reads of HiDPI frames landed off the text | reads at the recording's own pixels, tiled, never scaled; sizes times the display scale | tests 138, R18; A16 at 150% and 200% |
| 7 | `limitCovers` was quadratic | heap merging over each cover's 8 nearest | tests 13, 152 (twice the input, at most 2.3 times the time) |
| 10 | A spoken number said across sentences and number words was missed | the digit stream across captions and full stops; `and` ends a run; since the review found it back at 0fb0616 ([4], below), each run is read every way its words allow, so a number word that may be the number's own or the next sentence's never hides it (§7.2) | test 129; A7; [4]'s tests in `autoBlurSaid` and `autoBlurSaidReadings`, and the speech corpus (`autoBlurSaidCorpus`) |
| 11 | The matcher was built from the padded span | own spans for everything that finds text again; spoken forms from the hit's own words | tests 127, 192; P3's hits keep their own word span |
| 12 | Chapter title cards were not masked for spoken secrets | `privateView` masks `titles[]` where they are drawn | tests 22, 191; A7 (chapter names) |
| 13 | Tidy captions kept real words under private bleeps | masking by time, whole span when words do not line up | tests 18, 23; A7 (SRT, VTT, translation) |
| 14 | `saidStale` lost when captions changed during Find | `captionsSig` taken at Find's start | test 170 |
| 16 | A cover drag overwrote Find or Follow results arriving meanwhile | results through `afterGestures`, merged against the current project | tests 61, 170; A8 (a timeline edit during Find kept with the results) |
| 17 | `readCovers` was quadratic on huge projects | one linear pass | test 3 |
| 18 | Copy and paste of a cover pasted old items or an image | snapshots at copy time, own project only, no OS clipboard | tests 49, 72; A12 |
| 19 | Opening a version settled its suggestions | no settle step for covers; edits drop `found` themselves | tests 52, 201 |
| 20 | Covers past the total-key limit loaded coarser | writers never exceed the limits; readers only grow boxes | tests 2, 188 |
| 22 | A line box rounded past the frame's edge | clipped, never rounded past the edge | test 127 |
| 23 | A failed read was dropped silently | a lost area and the failed-reads line; caps answer `partial` | tests 84, 154, 222, R21; A10 |
| 24 | Names with a leading star were written to logs | stars stripped, names joined to `secretValues()` | test 35 |
| 25 | No heartbeat during the helper's open phase | heartbeat from start | tests 81, R1 |
| 26 | A failed reader download was not shown | `privacy.find.readerFailed` with *Try again* | test 79; A9 (a wrong file refused and said) |
| 28 | The names list was not reloaded after *Cover this text everywhere* | dialogs read the list again | test 62 |
| 29 | The panel and Settings kept separate reader states | one shared `useReaderState` | tests 91, 179, 184; A9 |
| 30 | The export note's buttons did not close the dialog | close first, then open | tests 174, 249; A18 |
| 31 | Focus going into and back from the Private info panel | §11's focus rules | test 168; A11 |
| 32 | Review's *Show all changes* lost focus | §11 | test 166 |
| 33 | Peek and Listen's labels missing from their accessible names | names include the row's title | test 167; A11's audit |
| 34 | The filtered empty Review list had no message | `privacy.review.emptyKind` | test 166 |
| 35 | The Check bar's line style | dashed waiting edges, `--warning` for Check, a text badge | test 66 |
| 36 | Selection did not follow focus on the Covers row | §11 | test 67; A11 |
| 37 | Focus after Follow's *Stop* and *Keep* | *Stop* keeps focus on *Follow*, *Keep covered* moves it to the section's title | tests 61, 213 |
| 1, 2, 8, 9, 15, 21, 27 | Not recorded by name (the outputs and finding lenses) | §9's row for every output path; the P4 walks | test 20 (equivalence), A2 and A2a-A2g (every output made from two recordings and compared, with a control that differs without covers), A1, A16 |

The six items the first build left undone:

| Left undone | Done here |
|---|---|
| Multi-select and group edit of covers | P1's `coverGroup.ts` and the group branches (tests 70-72, 75, 209); A12 selects three covers by Ctrl+click, checks the count and the disabled fields' reasons, changes colour, deletes and undoes, copies and pastes, and turns three blurs into covers |
| A16, the rendered tracking set, run end to end | `make-track-fixtures.mjs` (contracts) rendered by the e2e file; A16 runs Find on every case and on the evaluation frames at 150% and 200% and the held-out seed, and checks every planted item's ink in every source frame |
| The guide's *Blur an area…* coloured from whatever frame was paused | P1's `blurArea` at the step's own shot time. Integration found it still gave Dark in the app: the hidden video was read without `crossOrigin` (a tainted canvas) and was sought before its metadata. Both fixed with unit tests; A14 checks the colour is the step's shot frame's (red), not the paused frame's (blue) |
| Re-reads decoding from the start of the recording | P2's reads seek to the key frame before each read (R16: a read at 19 minutes decodes 11 frames) |
| Numbered tests folded into one file | every §17.1 number is its own `it`, checked by `autoBlurNumbers.test.ts` and each part's own count |
| A2's variants only as unit tests | A2a joins, A2b the 9:16 follow copy made from the Copies menu, A2c a title card's blurred background, A2d the raw-frame and WebCodecs routes, A2e the guide's shots and its PDF and HTML pictures, A2f motion blur, a magnifier and a blur shape, A2g a cropped project with and without a grade and a LUT |


## Tests

This section gives the tests as they stood at integration, after the rounds and at the final verification
(0fb0616). The review's fixes and the rebuilt rules added tests since (670 vitest files and 8,912 passing
tests at the head, against 664 and 8,640); every check run again on the head, against 0fb0616's runs, is
under *The verification of the head*, below.

### Unit tests (vitest)

- §17.1's numbered tests (1-258, each its own `it`, the numbers checked by `autoBlurNumbers.test.ts`) in
  48 `tests/autoBlur*.test.ts` files, plus integration's seven regression tests (the follow session's
  `[from, to]`, the forward exit, the backward scroll-in, the scroll-out frame, the hidden video's
  `crossOrigin` and metadata seek, Review's private row wrap, the reader's test mirror). Each was seen to
  fail with the old code put back, then pass.
- **Full run at integration** (`--maxWorkers=2`, private TMPDIR): 662 files, 8,597 tests: 8,586
  passed, 8 skipped, 3 failed. Run alone afterwards: `bleepBangla` "reads words joined by a hyphen…"
  passes (load); "bleeps them written another way…" is the known timeout (5.3 s against 5 s, a fix is
  on another branch); test 69 (`i18nExtractionLog`, every row of `x2.json`) failed because question 17
  changed three messages the extraction log records; the test now knows those three, each only at
  exactly §0's wording (3d00650), and passes. The first full run of this step, on the merged tree before
  integration's changes, had 8,579 passed and the known failure only.
- Both typechecks clean; `npm run i18n:check` passes (5,780 English messages, 26 namespaces);
  `npm run -s build` passes; `npm run notices -- --check` up to date.
- **At the final verification** (the tree of 6bda8d2, `fix/bleep-speed` merged): the full run
  (`--maxWorkers=2`, private TMPDIR) has 664 files and 8,648 tests: **8,640 passed, 8 skipped, none
  failed**, the known `bleepBangla` timeout gone; the 50 `autoBlur*` files hold the rounds' regression
  tests beside §17.1's numbers. Before the merge was pushed, `bleepBangla` alone (its spellings test
  0.6 s against 5 s) and the 143 caption, bleep, transcript and subtitle files with `autoBlurData`
  (2,551 passed, 8 skipped) passed. `npm run test:native` against the host helpers: 2 files, 13 tests
  pass. Both typechecks clean; `npm run i18n:check` passes (5,782 English messages, 26 namespaces);
  `npm run -s build` passes; `npm run notices -- --check`: up to date (753,403 bytes).

### Native

- At integration, `node scripts/build-native.mjs --require` in this worktree (its own `native/bin` copy):
  every helper built, `ssw-ocr.exe` within `OCR_BUDGET` with exactly `OCR_IMPORTS`.
- At integration, `node scripts/build-native.mjs --ocr-host`: the host helper for the e2e runs, built
  into this worktree's `native/ocr/target/host` and copied to `native/bin/ssw-ocr`, then taken out of
  `native/bin` again so the English guard and the other e2e files see the canonical `native/bin` (with a
  host `ssw-ocr` the Shapes tab shows the reader's download line); the e2e file finds the build in
  `native/ocr/target/host/release`.
- **At the final verification**: `node scripts/build-native.mjs --require` exits 0, every helper built
  (cargo found each up to date with its source), the two budgets it checks met (`OCR_BUDGET` for
  `ssw-ocr.exe`, `LLM_BUDGET`'s installed size for `ssw-llm.exe`); `ssw-ocr.exe` is 16,323,584 B
  installed and 4,086,548 B at brotli 11 with only `OCR_IMPORTS`. The host helper was built as
  build-native builds it (`cargo build --release --locked`, `CARGO_TARGET_DIR=native/ocr/target/host`)
  without the copy into `native/bin`, which holds no host `ssw-ocr`; the auto-blur run was given it
  through `SSW_OCR_HELPER`. The rounds after integration did the same. The helper's Rust tests, run
  again on the final source: the crate's 21 unit tests pass, and the CLI tests (`--profile test-fast
  --features fixture`, the pinned models, the scratch Python with numpy, OpenCV and PyYAML) pass 30 of
  32, R8 and R10 ignored as Windows only (484 s).

### The English guard

`guard-delta.mjs` on the merged tree after a warm-up launch: only additions (tab-shapes 7 elements, the
new settings-04 capture and 28 elements in each settings capture, palette-empty 5, shortcuts 10). After
question 17's commit: the same, and the Blur tooltip's new words. The baseline was re-recorded from two
identical runs (1ffd5ea), and A17 runs the guard in compare mode against it: passes.

At the final verification the guard ran alone in compare mode against that baseline, after a warm-up
launch (`smoke.e2e.cjs`): **passes** (95 s), so no text, box or picture on its tour differs from that
baseline; A17 passed again in the whole auto-blur run. Nothing was re-recorded.

### End to end at integration: `tests/e2e/auto-blur.e2e.cjs`

Run whole once on the final build with the host helper and the models in each test HOME's userData
(`SSW_OCR_MODELS`, checked by size and SHA-256), and the pictures saved (`SSW_E2E_DOC_SHOTS=1`).
34 cases passed and 18 failed in that run; A12, whose driver was fixed after it (9d0e8b4), passes run
alone on the same build, so 35 pass and 17 fail:

| Case | Result |
|---|---|
| A1 Find on a 60 s recording of eight frames with scrolls | **fails**: 20,187 of 20,495 item-frames covered (the misses on scroll frames, What is left 2); Find 345 s; Review lists 83 rows, Check first; Done reviewing keeps them |
| A2: MP4, WebM, MOV CineForm, GIF, transparent background, 120 fps, batch, per-chapter parts with their thumbnails, thumbnail PNG and the export dialog's preview, the guide's shots and PDF and HTML pictures, the timeline's This export | **pass**: every output identical over the two recordings (byte-identical files where deterministic) |
| A2 control | **passes**: without covers the control's three routes (MP4, the thumbnail and the export dialog's preview, the guide's pictures; 12 outputs) differ, so the comparison sees what is under the covers |
| A2a joins, A2b 9:16 follow copy, A2c title card's blurred background, A2d raw frames (MP4, WebM), A2f motion blur, magnifier and blur shape, A2g crop, crop with a grade and a LUT | **pass**, identical |
| A2d WebCodecs | **passes** within its own repeatability: the whole frame is held to 0.5% and the secrets' places to 2% (at most 1.38% measured; the planted noise would make nearly all differ). §17.3's 0.1% cannot hold for this encoder. Measured again after the rounds, one recording exported twice differs by 0.16-0.31% of a frame and up to 1.33% where the secrets are, and those pooled shares let a cover 3 px short of its secret pass; each output is now also checked to show a solid fill where each secret is (69f6d65, §17.3) |
| A3 Peek and Listen | **passes**: exports with Peek on identical over the two recordings; the tone gone under the private bleep with Listen on |
| A4 The original recordings | **passes**: the chip disabled with its reason; a stored choice exports with the notice and no media folder; main refuses the forged request |
| A5 Home thumbnail | **passes**: a Dark box at the cover's place, drawn through the crop |
| A6 Old projects and older Flown | **passes**: nine old projects saved byte for byte as the build of 37f9355 saves them; covers saved with two legacy shapes each; that build's export hides the secrets (within 8 levels of encoder noise) and draws each box solid |
| A7 Spoken secrets | **fails**: the card number and code are bleeped and the AI requests hold none of their digits; the new Spanish translation did not replace the one made before Find within 30 s |
| A8 One undo step | **passes**: Find's results one undo and one redo; a zoom added during Find kept |
| A9 The reader's download | **passes**: from a local mirror, resumed with Range after a cut, Remove, and a file that is not the pinned one refused and said |
| A10 A crash in one read | **passes**: the helper started once more, the failed reads recorded and said, lost areas covering them |
| A11 Keyboard and screen reader | **passes**: the flow by keyboard, the focus rules, one tab stop on the Covers row; the in-test audit (names, references, ids, dialogs, menus) finds nothing |
| A12 Multi-select | **passes** run alone after the whole run (`SSW_E2E_ONLY='A12:'`): the count, the disabled fields' reasons, colour, nudge, delete, undo, copy and paste, and three blurs turned into covers (8 covers after). In the whole run it failed at its last step only, because the driver did not reopen the Shapes tab before *Turn them all into covers* (fixed in 9d0e8b4) |
| A13 Polish with Find private info | **fails**: the covers hid 51% of a frame on average (What is left 1) |
| A14 The guide's Blur an area | **passes**: the cover is red, from step 2's shot frame, with the playhead on the blue page |
| A15 Follow and Everywhere | **passes**: the followed cover holds the email while it scrolls away; every place of the text covered |
| A16 tracking set | `tooltip` and `type-email` **pass**; `list-scroll`, `flick-scroll`, `browser-zoom`, `sticky-header`, `toasts`, the 150% and 200% sets and the held-out set **fail** the blackout check (28-100% of a frame covered); `select-text`, `window-drag` and `type-key` fail coverage (What is left 4) |
| A17 English guard | **passes** |
| A18 Export during Find | **fails**: the note showed *running*, *Wait for Find* kept Export disabled until the results were in, then Find's own coverage check found 9 item-frames of one scroll frame uncovered, so the export and *Stop Find and export* checks after it did not run |
| A19 Leaving during Find | **passes** |
| A20 Copies made before Find | **fails**: Bring them over and Also cover the copy work, but the clip's export differs over the two recordings on 209 of 1,145 frames (the scroll frames of What is left 2) |
| A21 Review at speed | **fails**: 201 rows, V turns Peek while reviewing on, 100 rows kept by keyboard, but the magnified view was gone afterwards |

### End to end after the rounds

Every case of `auto-blur.e2e.cjs`, each run alone without `TMPDIR` on the final build (24 November 2026,
source of 56c71a0; A17 again at 13ee1f0, which changes only its environment), with the host helper in
`native/ocr/target/host` (none in `native/bin`) and the pinned models; the English guard first, alone,
in compare mode after a warm-up launch. **Every case passes**, and the guard passes:

| Case | Result |
|---|---|
| A1 | **passes**: 20,495 of 20,495 item-frames covered, 8.6% of a frame on average; export identical over the two recordings; Find 27 s for the 60 s recording |
| A2 (11 routes), A2 control, A2a, A2b, A2c, A2d raw frames, A2f, A2g (2) | **pass** |
| A2d WebCodecs | **passes**, now with the fill check: no pixel of a secret's place 12 levels off its cover's fill in either output |
| A3-A15, A17-A21 | **pass**. A10 failed after 53272ca on two result lines (fixed in d2ae212). A17 failed when the runner set `SSW_OCR_HELPER`, which its guard inherited (Settings › Private info then offered the download, not the baseline's line); the guard now runs without the file's `SSW_OCR_` variables (13ee1f0) and A17 passes with and without it |
| A16 tracking set | **all ten pass**: list-scroll 1,564/1,564 (14.2%), flick-scroll 13,889/13,889 (12.1%), browser-zoom 1,188/1,188 (14.3%), select-text 720/720 (6.0%), sticky-header 1,588/1,588 (16.0%), window-drag 240/240 (2.1%), toasts 928/928 (6.9%), tooltip 480/480 (3.9%), type-email 117/117 (1.7%), type-key 118/118 (1.6%); plans of 1.1-4 units, Finds of 4-11 s |
| A16 held-out seed 9000 | **passes**: 44,460/44,460, 16.1%, 24 units, Find 127 s |
| A16 at 150% | **passes**: 44,100/44,100, 13.6%, 96 units, Find 266 s |
| A16 at 200% | **passes**: 44,100/44,100, 7.5%, 144 units, Find 358 s |

Of the other 77 end-to-end files, the six nearest what the rounds changed (Review, the export dialog,
the publishing pack, the Inspector and the commands) were run again, each alone on the same build:
`review-mode` (10 of 10), `export-pack` (5), `publish-pack` (4), `editor` (13), `commands` (5) and
`versions` (3) pass. All 77 ran again at the final verification (below).

### End to end at the final verification

`auto-blur.e2e.cjs` run **whole**, once, on the final build (24 November 2026, the tree of 6bda8d2), with
the host helper in `native/ocr/target/host` (none in `native/bin`), the pinned models through
`SSW_OCR_MODELS` and no `TMPDIR`: **all 52 cases pass** (2,206 s), so no case needed a run alone.

| Case | Result |
|---|---|
| A1 | **passes**: Find 27 s for the 60 s recording (the scan 24.7 s: 8 units, 293 lines, 98 covers, no read failed, nothing not followed); 20,495 of 20,495 item-frames covered, 8.6% of a frame on average (90th percentile 7.4%); Review 84 rows, 14 to check; the export 1,800 of 1,800 frames identical over the two recordings, byte-identical |
| A2 (11 routes), A2 control, A2a, A2b, A2c, A2d raw frames, A2f, A2g (2) | **pass**: every output identical over the two recordings (byte-identical where the route is deterministic); without covers the control's three routes (MP4, the thumbnail and the export dialog's preview, the guide's pictures) differ |
| A2d WebCodecs | **passes**: 0.000% of a secret's pixels off its cover's fill in either output |
| A3 | **passes**: the outputs made with Peek and Listen on identical; the 440 Hz tone gone under the private bleep (0.00000, against 374.6 before it) |
| A4, A5, A6, A8, A9, A12, A14, A18, A19 | **pass**; A6's nine old projects are saved with the bytes 37f9355 writes, and that build's export hides the secrets; A18's *Stop Find and export* run stopped Find with 0 covers (line 28 of `ab-whole.log`), so its export check judged nothing there |
| A7 | **passes**: two private bleeps (the card and the code); the captions, the new Spanish translation, the SRT and VTT sidecars, the chapter names and the AI requests hold no digit of them, and the sound is muted there |
| A10 | **passes**: the helper started once more, 2 reads failed, said and covered |
| A11 | **passes**: the flow by keyboard; the in-test audit (names, references, ids, dialogs, menus; axe-core is not installed here) finds nothing |
| A13 | **passes**: 13.4% of a frame on average |
| A15 | **passes**: the followed cover holds the email 0-4.5 s; *Covered 2 more places.* |
| A16 tracking set | **all ten pass**: list-scroll 1,564/1,564 (14.3%), flick-scroll 13,889/13,889 (12.0%), browser-zoom 1,188/1,188 (14.3%), select-text 720/720 (5.8%), sticky-header 1,588/1,588 (16.0%), window-drag 240/240 (2.1%), toasts 928/928 (6.9%), tooltip 480/480 (3.9%), type-email 117/117 (1.7%), type-key 118/118 (1.6%); plans of 1.1-4 units, Finds of 3-11 s |
| A16 at 150% | **passes**: 44,100/44,100, 13.6%, 96 units, Find 248 s |
| A16 at 200% | **passes**: 44,100/44,100, 7.5%, 144 units, Find 337 s |
| A16 held-out seed 9000 | **passes**: 44,460/44,460, 16.1%, 24 units, Find 128 s |
| A17 | **passes**: the English guard in compare mode |
| A20 | **passes**: *Also cover the copies* and *Bring them over*; the clip's 1,145 frames and the duplicate's 1,800 identical over the two recordings, byte-identical |
| A21 | **passes**: 100 rows kept by keyboard in 1.9-2.1 s; the outputs made meanwhile identical |

**Find's speed, measured in this run.** A1's Find took 27 s for its 60 s recording: 0.45 of its length,
within §5.11's band of 0.45-0.55 (27-33 s converted to this machine). The evaluation sets' plans run over
their budgets as §5.4 point 7 allows (24, 96 and 144 units against 18, 36 and 36), so the band does not
bound them: their Finds took 128 s (held-out), 248 s (150%) and 337 s (200%) for 144 s each. The tracking
cases' Finds took 3-11 s for recordings of 2-17.8 s at 60 fps.

### Every other end-to-end file

At integration: the 77 other files in `tests/e2e/` (the English guard among them), each run alone under
`xvfb-run -a -s "-screen 0 1920x1080x24"` without `TMPDIR`, on the final build (source of 3d64b0b; the
commits after it change tests and docs only), with the canonical `native/bin` (no host `ssw-ocr` in it):
**all 77 passed on the first run**, none needed its one retry. 4,221 s in all; the longest were
`editing-polish` 216 s, `export` 189 s, `offline-captions` 155 s, `camera-director` 144 s. The English
guard passed in compare mode against the re-recorded baseline. No real failure was found, so no fix or
regression test came from this run.

**At the final verification** (the build of 6bda8d2, the same way, after the whole auto-blur run; the
English guard ran alone before it, above): the 76 other files ran one at a time, 4,305 s in all.
**75 passed on the first run.** `native.e2e.cjs` failed once, in its case for the real `ssw-capture.exe`
under wine: `record --window` of wine's desktop window ended with exit code 0 where the case expects 3,
with the same message (*Windows.Graphics.Capture is not available*); run again alone, the whole file
passed (8 of 8) and the helper ended with 3. The capture helper and the recording code are not part of
this wave and were not changed by it, and the retry passed, so it does not count as a real failure. The
longest files were `editing-polish` 229 s, `output-formats` 199 s, `export` 193 s, `offline-captions`
156 s and `camera-director` 153 s. Three parts skip for want of what they need, as at integration:
`packaging.e2e.cjs`'s `verify-dist` part (no Windows installer is built here) and `editing-polish`'s E1
and E13 (a build of Flown from before wave 10 in `SSW_E2E_BASELINE_APP`, the prepared download beds in
`SSW_E2E_SOUND_RELEASE`). No real failure was found, so no fix or regression test came from this run.


## The independent review and what followed

An independent review read the tree of the final verification (0fb0616, 24 November 2026) through five
lenses, each with a reviewer of its own and one or two verifiers who ran every finding before it counted: the
outputs (every path a frame or a text leaves Flown by), Find's finding of text on the screen, spoken secrets
and projects, the reader and its UI, and the build's integrity (its tests, its design text and this report
against the code and the logs). It confirmed **28 findings, 10 high, 11 medium and 7 low**, and refuted 4;
none was left unverified. Their fixes were merged at f50145f (25 November). Four check rounds of those
fixes followed, their fixes committed on this branch on 30 November, and three of the findings ([4], [11]
and [16]) kept coming back. The two rules behind those three, a pushed stack of pop-up
notifications (`notices.ts`, §6.13) and the secrets said aloud (`said.ts`, `saidDigits.ts`, `spoken.ts`
and `tables.ts`, §7.2-7.3), were then rebuilt on corpora of every case written so far (30 November and
1 December), checked and fixed in three more rounds, checked a last time, and fixed in two more rounds after
the owner's three decisions of 2 December 2026. The code stood at ee5daa4 (3 December) until the owner made
the text reader's mirror the same day: one commit then set `READER_MIRROR` (*What needs a person*, checked as
*After the head: the mirror* says); every other commit after ee5daa4 changes documentation only.

### The review's findings and their fixes

The numbers in brackets are the review's own. Each change of code is its own commit with a test that fails
with the old code put back, seen by its fixer and again by the check rounds; some commits named beside them
only add a test or change the design's text (the section is named). The last column names the test files
(`tests/<name>.test.ts`) that hold the tests, and A-numbers are cases of `auto-blur.e2e.cjs`.

| # | Lens, severity | Finding | Fixed by | Tests |
|---|---|---|---|---|
| [0] | outputs, high | Graphics made from the captions before Find (list cards, keyword pop-ups without an anchor, counter labels, quote cards) drew the secrets said aloud | abd6d24; 0f06541 for the captions' AI summary when copied | `autoBlurGraphicsMask`; `captionsPanel` |
| [1] | outputs, high | *Copy chapters* and the per-chapter names used the stored chapter titles | 9787455; 3c979a5 (one pure helper, `exportNames`); 8473d3a (§7.5) | `autoBlurOutputNames` (the guide's name among them), `importedProject`, `captionsPanel` (the name Export captions offers); A7 now also checks *Copy chapters* and the file names |
| [2] | finding, high | A key typed or pasted on a terminal's last line, then Enter: the typing rule held its band where the key scrolled to, so the key showed outside its cover while it was typed | 58fe66c, 5d5dc1e | `autoBlurScan`, `autoBlurWalk` (three); A16 `key-then-enter` (843572f, 774b5ef) |
| [3] | finding, high | Stop while a span's walks ran left the starts they had not reached covered only from or to their read | f5c1200 | `autoBlurScan` |
| [4] | spoken-projects, high | A number beside a number word across a sentence end ("4917 6123 4567 8904. One second" read as 17 digits): the first version's finding 10 back | a93adc3, 89a492e, then the check rounds' fixes, then the rebuild (below) | `autoBlurSaid`, then `autoBlurSaidReadings` and the speech corpus (`autoBlurSaidCorpus`) |
| [5] | spoken-projects, high | A translation sent before Find and answered after it was stamped as masked, so the card showed in burned-in and exported translated captions; the reverse race kept bullets | 8ee39eb (`maskedWhenSent`) | `autoBlurTranslateAgain`, `autoBlurMasking`, `captionTracks`, `languagesSection`, `provenance` |
| [6] | reader-ui, high | The Covers row moved the focus to the n-th drawn bar when the timeline drew only part of the row, so Delete uncovered another cover | df8fb7f, 3816878 | `autoBlurCoverUi` |
| [7] | integrity, high | A key pasted after a label already on screen was read through a settle area that cut the label (`ken:`) | 8334450; 1e0fab2 (the reach stops at 960 screen px, not video px); 90fde13 (the stretch past the stop read beside the area); db35c4e (§5.4) | `autoBlurPlan`, `autoBlurScan`; A16 `paste-after-label` (d7bf985) and `long-key-after-label` (a6783f4) |
| [8] | integrity, high | `aws configure`'s "AWS Secret Access Key [None]: " was not read as a label | 3420f5f (a hint of up to 40 characters in brackets or parentheses before the colon) | `autoBlurScreenRules` |
| [9] | integrity, high | Output file names (the chapter parts, the batch files, the default save name, the guide's file) came from the raw project | as [1] | as [1] |
| [11] | finding, medium | A pushed stack of toasts was never covered at its new slot, nor the new toast | d5b7539 with A16 `toast-push` (3ff5156), then 5983838, 0014fc0 and f1fd9c5, then the rebuild | `autoBlurFound`, then `autoBlurStack` and the stack corpus (`autoBlurStackCorpus`) |
| [12] | finding, medium | The helper's ffmpeg time limit counted time paused while recording | 184e74b, 18e488a | the Rust test `time_paused_does_not_count_against_the_limit` |
| [13] | finding, medium | A failed read's lost area started at the failed read's own frame | 6a6f053, 4d45c7c | test 154 and new `autoBlurScan` tests |
| [14] | finding, medium | The look cache of a recording over about 24 minutes (a line over 16 MiB) was never read back | c4730ec (`parseLookFrames`) | `autoBlurScan` |
| [15] | finding, medium | The template search that evidence of absence rests on used a grid coarser than the helper's ±8 px window | fc33525 (a candidate every 16 video px); ba8670e (skipping what cannot hold the text, a shared integral image, faster scoring); c52da65 (§5.8, the cost) | `autoBlurWalk` (three); the Rust tests of `follow.rs` |
| [16] | spoken-projects, medium | A code said in pairs was never found | a93adc3, 20724f2, 63ed6a9, then the rebuild | `autoBlurSaid`, then the speech corpus |
| [17] | spoken-projects, medium | Tidy captions' AI fix stored the bullets of a masked request | 9922434 (`keepMaskedCaptions`) | `cleanupAiFix` |
| [18] | spoken-projects, medium | A number found with a filler or a less common number word got no digit form | db9610c (`runDigitsOf`) | `autoBlurSaid` |
| [20] | reader-ui, medium | Stop in Follow or in *Cover this text everywhere* stopped Find too | 7f0840e (`privacy:stopFind` takes the run's request id) | `autoBlurCoverUi`, `autoBlurFindIpc` |
| [21] | finding, low | One helper death while following failed every later span, and a helper ready only after its wait stayed open | fdc649a | `autoBlurScan` |
| [22] | spoken-projects, low | Tidy captions with bleeping cut at 2,000 bleeps and lost the latest private bleeps | 407db6d (`keptBleeps`) | `autoBlurData` |
| [23] | reader-ui, low | Follow pressed with the keyboard dropped the focus | 39f9eae | `autoBlurCoverUi` |
| [24] | reader-ui, low | A length chosen with the keyboard in Add cover's menu dropped the focus | 39f9eae | `autoBlurCoverUi` |
| [25] | reader-ui, low | *What Find does not see* opened inside the result line's live region | 9175435 | `autoBlurFind` |
| [26] | reader-ui, low | The copies offer ignored the copies it skipped and could say it covered 0 copies | d618142 (one new message, `privacy.copies.notCovered`, with its meta: 5,783 English messages) | `autoBlurNotes` |
| [27] | integrity, low | *Cover this text everywhere* showed Find's whole estimate when it only searches the reads main kept | ab84d48, 782502b | `autoBlurCoverUi`, `autoBlurFindIpc`, `autoBlurScan` |

**Duplicates.** [10] (outputs, medium) is [5]'s race seen from the translated captions, and [19]
(spoken-projects, medium) is [1] under the same title; [9] is [1] seen in more outputs and was fixed by the
same commits. The reader-ui lens's third item, refuted below, is [12] seen from the recorder.

**Refuted, and why.**

- The finding lens's seventh item (at 60 fps the read of the burst a recording ends in comes a frame after the
  frame its walk starts from): the union keys between analysed frames keep the text covered (`drawnBox`); in
  its verifier's run no frame of 24 was uncovered at 1,500, 600 or 240 px/s; in a probe of eased wheel
  notches, the recording stopped as a new notch started and the text arriving in its last 0.5 s, a 2-5 px
  sliver of a 20 px line showed on 5 of 31 frames, which a rendered end-to-end case ending mid wheel-scroll at
  60 fps would settle, its verifier said.
- The spoken-projects lens's eighth item (masked number words keep their letter count, narrowing a PIN said in
  words to at most 256 candidates): that is the design (§7.3, §7.4, §0 question 19), held by tests 18 and 21.
- The reader-ui lens's third item (recording for over a minute while Find runs trips the helper's ffmpeg
  limit): not reachable, as the helper pauses only while the recording toolbar shows, a recording starts
  from Home, and leaving the editor stops Find. [12] fixed the limit anyway.
- The integrity lens's fifth item (a key read out with its label gets no private bleep): far-fetched, and
  stated in §16.0's contracts, and since 09b6dbc in §7.2 too: no spoken kind is a key (`SAID_KINDS` holds
  card, code, phone, ID, password, email and name, as a probe confirmed). FEATURES.md and RELEASE-NOTES.md
  said a key read out gets a private bleep; both now say which secrets said aloud are bleeped (90fd2b2).
- [18]'s second half (a phone typed with its area code in brackets, with +1 or with dots keeps its typed
  copy readable) was refuted by its verifier; the first check round after the rebuild masked those typed
  copies later (its P5, below).

**Fixed in the same work, not a finding.** The PC's phone region now comes from Windows' format locale
whatever the UI's language (7fe297d, 34289ba; `autoBlurFind`): *Phones of an English UI*, which *What is
left* listed as found since.

### The four checks of the fixes

Each check re-ran the review's probes on the merged fixes, checked that each new test fails without its
fix, and probed around each fix. Their fixes were committed on this branch on 30 November.

1. **On f50145f** (a check of the finding fixes and one of the text and UI fixes). High: at 100% display
   scale a value whose padded area came near 960 px got a short reach, and its label was cut ([7]:
   64-character secrets after common labels in a 16 pt terminal font); 89a492e's gate dropped whole runs
   ([4], the first version's finding 10 back). Medium: d5b7539 kept a stack covered to the end of the
   recording whenever the corner changed ([11]); the pairs rule took times, prices and ratios for codes
   ([16]). Low: a code in two groups parted by a full stop lost its joined form; the `autoBlurOutputNames`
   test of *Copy chapters* and the file names passed without its fix. Settled by 90fde13, 5983838, f33aa74,
   20724f2 and 3c979a5, with a6783f4 (A16 `long-key-after-label`), db35c4e and 8473d3a.
2. **On 8473d3a.** High: 5983838 ended a stack at its last change of its own, not at its last toast's
   going (low: corner changes still kept it); f33aa74 lost a number's last digits when the speech went on
   after it. Medium: 20724f2 lost pairs after fillers, ellipses, the Bangla or Hindi word for "number", the
   Spanish label and repeats. Settled by 0014fc0, a23407c and 63ed6a9.
3. **On 63ed6a9.** The stack, high: its count missed toasts arriving with the page or within a push;
   medium, changes that were no going counted as goings; low, two goings 0.1-0.3 s apart counted as an
   arrival. The speech, medium: one ellipsis inside a number cut it; low, the series rule joined the next
   sentence's number word, a repeat was doubled, and two conditions no test held. Settled by f1fd9c5,
   997ca01, 7bd2f95 and 8afdc25.
4. **On 8afdc25.** The stack, medium: its look-ahead could not tell a new arrival from a toast still
   there; low, one frame at an edge, three conditions no test held, and §6.13's claim of 150% display scale
   (all 1,000 random seeds were at 100%). The speech, medium: 997ca01 broke ellipsis dictation; low, a
   number word before a code joined it, a code said three times got one form, and §7.2 was stale. The
   speech was settled by 61e4c33, 83e467f, 83cd9c3 and 1907446. The stack's patch was never committed: the
   rule was rebuilt instead, and the patch became a version the corpus compares (`1907446+fxF-partial-11`
   below).

Round after round a fix for one case of [4], [11] or [16] broke another case no test held: each rule had
grown case by case, with no set of every case to measure a change against.

### Why the two rules were rebuilt, and how

Both rules were rebuilt on 30 November and 1 December under three principles: (a) privacy first: where the
evidence reads two ways, cover both readings; (b) bounded: every over-cover has a stated cap, and false hits
stay within their limits (decision 8 for notices; tests 133 and 134 and the corpus' must-not-hit vectors for
speech); (c) simple: the rule fits in a short paragraph a reviewer can check against the code, and each
condition is pinned by a test that fails when the condition is removed, checked by mutation. First a
corpus for each rule: every case the review, the four checks, the fixers and the tests had written, each
with its truth, new families generated for what none of them covered, and a harness that runs any version
on the corpus in one command. The corpora live in the build's scratch folder (`rethink/stack-corpus` and
`rethink/speech-corpus`), not in the repository; the unit tests `autoBlurStackCorpus` and
`autoBlurSaidCorpus` hold cases taken from them. Then two designers for each rule each wrote a design and
measured it on the corpus, and a builder judged the two and built one.

**The stack corpus**: 23 families, 6,513 cases written, 5,951 of them distinct, 8,972,247 toast frames.

| Family | Written / distinct | Family | Written / distinct |
|---|---|---|---|
| review | 6 / 6 | new-top-right | 45 / 43 |
| check1 | 14 / 13 | twins | 8 / 8 |
| check2 | 228 / 225 | opaque | 156 / 74 |
| check3 | 137 / 129 | random-fxE | 1,000 / 1,000 |
| check4 | 504 / 504 | random-fxE-scaled | 1,800 / 1,800 |
| fixers | 593 / 180 | random2 | 1,000 / 1,000 |
| a16-real | 7 / 4 | no-toast-real | 83 / 46 |
| new-long-gaps | 288 / 280 | no-toast-synthetic | 2 / 2 |
| new-anim-off | 104 / 104 | no-toast-random | 24 / 24 |
| new-click | 192 / 192 | no-toast-popups | 24 / 24 |
| new-scroll | 216 / 211 | speed | 2 / 2 |
| new-distractors | 80 / 80 | | |

**The speech corpus**: 18 families, 8,324 vectors with 21,322 typed copies; 183 vectors must give no hit,
19 are soft (no secret, but numbers that read as one, so a hit is counted apart), and 212 sit under a limit
the design states.

| Family | Vectors | Family | Vectors |
|---|---|---|---|
| review-2nd | 50 | gen-breaks | 1,597 |
| finding10 | 7 | gen-breaks-bn | 161 |
| check1 | 91 | gen-breaks-hi | 126 |
| check2 | 146 | gen-breaks-es | 156 |
| check3 | 42 | gen-neighbours | 721 |
| check4 | 42 | gen-repeats | 274 |
| fixers | 23 | gen-fillers | 217 |
| tests | 92 | gen-split-ids | 486 |
| check4-gen | 3,998 | gen-must-not-hit | 95 |

The stack's measures are: toast frames left uncovered, seconds of cover past the toasts, stacks covered more
than 30 s past their last toast, notices over no toast, and the cases' own expectations failed. The speech
rule's are: vectors that leak (a secret word heard or a typed copy readable), secret words heard, typed
copies readable, hard and soft false hits, neighbouring words bleeped that the words cannot tell from the
secret's, words bleeped past the item, and safe texts masked.

**The stack's two designs**, on the 5,951 distinct cases:

| Version | Frames uncovered | Cover past the toasts | Stacks over 30 s | Notices over no toast | Expectations failed |
|---|---|---|---|---|---|
| A (ae0d91c): each row of the stack's column is empty, held or in doubt, and the stack is followed until 30 s after the last change that could have brought a toast; 52 conditions, every mutant killed | 921,707 | 33,371 s | 47 | 192 (1,147 s) | 62 |
| B (65fd75b): a stack ends only on evidence that its corner is empty; 40 conditions | 1,008,030 | 40,540 s | 72 | 212 (1,200 s) | 63 |
| The lead then, 1907446 (a count of the stack's toasts) | 1,178,156 | 35,857 s | 31 | 263 (1,243 s) | 196 |

A left fewer frames uncovered than B in 1,166 cases (93,433 frames), B fewer than A in 7 (7,110). Once B's
corner is empty, every change of the page extends its watch by 30 s, so behind a busy page a stack never
ends: on a family the builder added (`new-after-stack`, 144 cases: 48 busy ten-minute pages, 24 of them with
corner pop-ups the user opens, each with a pushed stack at its start with animations on and off, and again
with no stack as the control) B made 66 more notices over no toast than on the same pages without the stack
(4,808 s, covers up to 155 s long), A 6 more (370 s) and 1907446 none more. The builder chose
A and grafted nothing of B: B's evidence that a toast is kept helps only toasts shown 30-60 s, which no
notice rule finds, and it needs following past the 30 s cap. Merged at 36bb007; on the 6,095 cases with the
builder's family it leaves 921,707 frames uncovered, 33,374 s of cover past the toasts, 47 stacks over 30 s,
291 notices over no toast (3,036 s) and 62 expectations failed, against 1,178,156, 35,907 s, 31, 356 and 196
at 1907446.

**The speech rule's two designs**, on the 8,324 vectors:

| Version | Vectors leaking | Words heard | Copies readable | Hard / soft false hits | Neighbours bleeped | Past the item | Safe texts masked |
|---|---|---|---|---|---|---|---|
| A (7fc55f1): every reading of a run, one hit for their union; 11 conditions | 1,089 | 2,341 | 1,423 | 14 / 13 | 4,273 | 52 | 3 |
| B (a66be66): a table of five rows for the breaks inside a number | 879 | 1,675 | 1,237 | 14 / 13 | 3,739 | 52 | 2 |

B leaked less on 278 vectors, almost all through its rule for codes said in pairs; A less on 147, where B's
rows 2 and 3 keep the next sentence's number word heard ("my PIN is four eight two nine. Thirteen and then I
press enter" leaves "Thirteen" heard), against principle (a). The builder chose A with B's pairs rule,
narrowed: a full stop parts pairs only as a code word's value, and three pairs anywhere in the label context
only when said in one go, because B's rule as written took "Look at the code on line twelve. Fifteen.
Twenty.", "It runs at ten. Eleven. Twelve." and "lines 12. 15. 20" for codes. A family of 11 vectors written
to judge the two (`judge`) added three rules: a tens word joins the ones word after it only with no mark
between ("30… Two" and "ten five" are two numbers); repeats are found from any edge; and a code read labels
the same number said again within 12 words or 10 s (the first round below dropped that distance). On the
8,335 vectors with that family the build (33ee896) gives 767 / 1,506 / 873 / 14 / 13 / 4,295 / 52 / 4 in the
table's order, against A's 1,095 / 2,358 / 1,435 / 14 / 13 / 4,277 / 52 / 5 and B's 884 / 1,682 / 1,247 / 17 /
13 / 3,744 / 61 / 3. All 36 of its conditions are killed by mutation. Merged at 69583c4.

### Three check-and-fix rounds after the rebuild

Each round had a checker for each rule (the corpus run on the head against every version, case by case;
probes for defects the corpus did not hold; a mutation check of each condition; the design read against the
code), then a fixer for each rule, who added the check's cases to the corpus as a family of its own
(`check-r1`, `check-r2`, `check-r3`), ran every earlier version on it, and fixed each confirmed problem with
a test seen to fail first. The P-numbers are the checks' own.

**Round 1** (merged 1 December):

- The stack, 7 problems, 22 commits (3133157 to 19a5742), merged at 5593433. P0 high: a change behind the
  stack's see-through toasts was read as their going, and both went uncovered. P1 a toast of a pushed stack
  replaced or redrawn in place read as its going; P2 a video playing in the corner column kept a stack
  followed and made stacks with no toast; P3 toasts at common display setups fell outside the 12-30% width;
  P4 stated bounds no test held; P5 false notices when the page scrolls after a stack; P6 the column growing
  with the pointer.
- The speech, 11 problems, 14 commits (0960606 to e1abce4), merged at ddd786c. P0 high: a pause written
  inside a tens number split it (a regression against 1907446). P1 the forms cache thrown away at each
  caption keystroke (32 ms each on a two-hour transcript); P2 joined readings with no cap (false card hits of
  27-51 words in long lists); P3 a code said again late, or once before its code word, heard; P4 conditions
  no test held; P5 phones typed with a country code, with dots or with the area code in brackets; P6 a
  leading "oh"; P7 "double" and "triple"; P8 modals before "be" beyond will, would, should and must; P9
  decimals and prices near a code word taken for codes; P10 stale text.

**Round 2** (merged 1 December):

- The stack, 8 problems, 8 commits (5b60e8e to db542d0), merged at a277892. P0 high: with animations off a
  toast replaced or redrawn at once in its slot was never covered (a regression); P1 high: the push's settle
  condition rejected real pushes when something behind the slot kept changing. P2 a start one analysed frame
  late at 48-240 fps; P3 no cap on how long a stack is followed; P4 hover highlights behind the see-through
  toasts; P5 eleven more bounds no test held; P6 text; P7 a cover item 34 ms long.
- The speech, 12 problems, 21 commits (02f5f71 to ff52b6e), merged at d14590e. P0 high: a card or a
  Bangladeshi mobile said pair by pair taken for a list read aloud (a regression). P1 hesitations inside a
  tens pair; P2 and P3 conditions no test held; P4 the price of "a code read labels every other saying of its
  number" measured where it could not show; P5 only "is" and its translations in the table, not "was" or "be";
  P6 the code shape as §7.2 stated it; P7 phones typed with a trunk 0; P8 a short number right after a code;
  P9 digit words joined with hyphens; P10 PINs that are birth years; P11 text.

**Round 3** (merged 2 December):

- The stack, 8 problems, 11 commits (e10fde7 to da20813), merged at a1c21fd: P3 a tall toast pushed by an
  ordinary one; P4 toasts over 840 px and 30% of the frame at 300% and other high-DPI laptop scales; P5
  twelve conditions no test held; P6 text; P7 a toast already showing when the recording starts. Three were
  left for the owner, as each traded privacy against older test expectations or against decision 8: P0 high,
  **K10**, the phantom twin (with animations off, a toast replaced in its slot at once was left uncovered
  whenever a newer one appeared at once in that slot within 30 s); P1, **K11** (in a stack, a toast in doubt,
  its rows crossed by a page change or come next to one, was covered only up to that change however long it
  stayed); and P2, **K12** (a picture-in-picture video whose motion reaches its window's right edge is taken
  for toasts sliding in: 653 notices over no toast on 24 recordings without a toast, 72 at 1907446).
- The speech, 9 problems, 12 commits (18a7372 to 1188d08), merged at 641cc74. P0 high: a secret said in
  number words stayed readable in the texts made from the captions before Find (the spoken forms were digits
  only); P1 high: an email said with "dot" in its name kept its typed copy readable. P2 numbers said as a
  password or a one-time password; P3 `:` and `=` never matched; P4 English digits written in Devanagari; P5
  26 conditions no test held; P6 card readings across lists of single digits; P7 a secret said inside an
  ordinary bleep made before Find; P8 a CVV said aloud.

b979e0d, a commit of the test plan after the round's merges, is the tree the final check read.

### The final check

On 2 December a checker for each rule read b979e0d. Each ran its corpus on b979e0d, d14590e and 1907446
together and compared them case by case, looked for defects the corpus did not hold (realistic recordings
and transcripts first), checked each of the third round's conditions by mutation, and read §6.13 and
§7.2-7.3 against the code. Apart from the two P7s below, the third round broke nothing that worked at d14590e:
no case or vector of the corpus as it then was got worse, every number in the design's measures reproduced,
and every test the round added failed without its change. Of what the check found, both P7s were new in the
third round (the stack's comes from 273b265, the taller toast's push), and so was the matter of the stack's
P4, §6.13's text on that round's own changes (the 5120 px stack, the costs of its slide-in and stillness
requirements); the rest was older, or a condition no test held. The P-numbers are the check's own.

**The stack**, on the 7,614 cases of the corpus then (10,179,732 toast frames): b979e0d left 838,673 frames
uncovered, d14590e 926,926 and 1907446 1,507,471.

| P | Severity | Problem | Measured at b979e0d | How it was settled |
|---|---|---|---|---|
| P0 | high | A toast on screen while the page under it scrolls was never a notice: a move in the look data counted against a notice wherever its box overlapped the notice's, and the helper gives a scroll's move the whole scrolled region's box | 11,408 frames on the scroll cases; on 1,740 cases of toasts laid over the real recordings' look data (580 each of a lone toast, a pushed stack and a tall pushed stack) 227,578 frames, lone toasts wholly uncovered in 340 of 580 | Fixed in the fourth round (d46a976) |
| P1 | medium | A toast taller than 35% of the frame's height (one with a picture, a reminder with its buttons) is never a notice; at 1080p 150% that is one of about 240 px or more at 100% | 48,258 of 111,744 frames in 182 of 384 cases, 35 sliding toasts wholly uncovered; 11,729 frames in 17 corpus cases | Stated in §6.13 (e4c6427): no clean rule was found |
| P2 | medium | A push the page partly hides is covered only from 0.5 s before its move shows | 4,770 frames in 76 cases that a 1.5 s look-back covers, with none worse | Stated |
| P3 | medium | Conditions of the third round no test held (the taller push's two still frames and their qualifiers, the stack's direction, the slide-in strip's three tiles), and four bounds no case tells apart that §6.13 did not state | Six still frames instead of two leave 35,508 more frames in 54 cases of a probe | Stated with what moving each costs; the four bounds added to §6.13's list |
| P4 | medium | §6.13 called a 5120 px stack uncovered, and gave the costs of the slide-in and stillness requirements without most of the frames they leave | The 5120 px stack is uncovered only with animations off | Corrected (e4c6427) |
| P5 | medium | A toast that comes less than 2 s before the recording ends is never covered: it lives less than a notice's shortest life | 592 frames in 16 cases | Stated |
| P6 | low | A tall toast pushed about 0.36 s after it came: both are left uncovered, and their slide-outs become covers over the emptied corner | 11,896 of 12,321 frames in 18 cases, and 211 s of cover | Stated |
| P7 | low | At 4K and 1440p at 150%, a taskbar clock or badge changing under a lone toast as it goes reads as the taller toast's push | 30 s over the emptied corner in each of 3 cases | Stated |

Not verified: whether Windows with a right-to-left display language (Arabic, Hebrew) shows toasts at the
bottom left. If it does, none is found there, as a notice's right edge must lie within 3% of the frame's. The
check also re-measured the three conflicts the third round had left for the owner: K10 left 16,738 frames in
24 phantom-off cases and 10,404 in 12 phantom twins uncovered, K11 37,296 and 66,300 frames in the long-page
and doubt-long cases, and K12 made 653 notices over no toast (3,382 s).

**The speech rule**, on the 9,015 vectors of the corpus then: b979e0d gave 768 vectors leaking, 1,565 secret
words heard and 884 typed copies readable, d14590e 806 / 1,625 / 998 and 1907446 3,592 / 4,592 / 9,722. The
table gives each problem's vectors / words heard / typed copies as §7.2 and §7.3 now state them, measured on
the corpus with the check's cases added.

| P | Severity | Problem | Measured | How it was settled |
|---|---|---|---|---|
| P0 | high | An email whose domain the transcript writes as one word ("You can email me at john at gmail.com.") gave no hit: the rule needed "dot" said as a word | 6 / 20 / 7 | Fixed in the fourth round (0041307) |
| P1 | high | An email said after an ordinary word ("reach me on", "contact", "mi correo es"), or with digits or two dots in its name, kept its typed copy readable, and a long name had its first word heard; the Bangla dash in the address table never took effect | 14 / 2 / 15, and the dash's vector | Fixed in the fourth round (2278099) |
| P2 | medium | A one-time password said in pairs right after "one-time password", with no "is" | 3 / 12 / 9 | Stated (261b349) |
| P3 | medium | 13 mutations of the third round's conditions passed every test, so §7.2's "Every condition held by a test" was untrue | | Six are held by the fourth round's address test (the table words hyphen, guion or guión, নেট and অর্গ, the table's lower-case lookup, and ড্যাশ); two change nothing a test can see; five are stated as held by no test: the password run lookup's `r.first <= k`, the 4-digit floor of a password's digit forms either way, a colon before closing quotes or brackets read as "is", and repeated signs ("==") |
| P4 | medium | A phone number given as "reach me at", "text me at", "ring me on" or "ping me at", or a US social security number as "my social" | 6 / 38 / 25 | Stated, with the phone words listed |
| P5 | medium | A password said aloud keeps its typed copies readable unless they are typed with the words said: a filler after "is", a number in words, words typed joined | 5 vectors, 9 typed copies | Stated in §7.3 |
| P6 | medium | A dash, an ellipsis or a comma written as a word of its own inside a number ends the run ("my PIN is 48 — 29") | 5 / 17 / 15 | Stated |
| P7 | low | New in the third round: a password's runs of four digits or more mask that number in every text of the video ("Released in 2024", "2048 game") | 6 safe texts masked on 2 vectors, none at d14590e | Stated as a cost in §7.3 |
| P8 | low | "The CVV code is one two three" is no CVV's value | 2 / 6 / 6 | Stated |
| P9 | low | An email at a top-level domain outside the table (.de, .ca) gives no hit, and one at .com.au leaves "dot au" heard | 3 / 12 / 3 | Stated, with the table listed |
| P10 | low | Stale text: this report's note that test 133 gives 10 hits (9 since the first round after the rebuild), spokenForms' doc comment (it left out a password's digit forms), and runReadingsOf's doc comment (only tests have used it since 69583c4) | | Corrected: c3a7f43 (this report), 2278099 (spokenForms), 261b349 (runReadingsOf) |

§7.3 also states that Spanish "guion bajo" is not a separator word. For several of the problems left the
check measured a candidate rule on the whole corpus: for the stack, a 1.5 s look-back (P2) and no shortest
life for a box still showing when the recording ends (P5), neither worse in any case; for the speech, P2, P4,
P5, P6, P8 and P9, each leaving every corpus vector as it was and test 133 at 9 hits. They were not applied,
by the owner's third decision below; they are in the check's folders in the build's scratch folder
(`cv/final-stack`, `cv/final-speech`).

### The owner's decisions of 2 December 2026

The owner answered three questions after the final check (about 18:15 UTC):

1. K10 and K11, two notice leaks only a longer cover closes: "Yes, privacy first". Close both. Covers may
   run longer, never past the 30 s cap, and the 12 older test expectations that say the cover must end
   sooner (K10's six and K11's six) may be changed to allow that.
2. K12, picture-in-picture video at the window's right edge: "Privacy first". Keep the rule. Its false
   covers over such videos (653 on the 24 pip-edge recordings, each 305 s with four minutes of the video,
   72 at 1907446) are accepted against decision 8, and the user deletes them in Review. The stricter rule
   (t-f4a) is not used.
3. "Fix, test, then ship": one last fix round for these choices and the final check's three serious
   problems (the stack's P0 and the speech rule's P0 and P1), then a full test pass, then update the main
   branch ccr-b6df7cf7-yked87. The rarer leftovers are listed as known limits.

### The fourth fix round

**The stack** (fix/w13-stack-r4, merged at fac3f56 on 2 December):

- d46a976, the final check's P0: a move counts against a notice only when half or more of its region lies
  inside the notice's box, as the notice's changed tiles are already counted; a box whose own content moves
  is still no notice. Its test (autoBlurFound, 'A toast on screen while the page under it scrolls is a
  notice...') fails at b979e0d. The check's cases joined the corpus as the family `final`; on it the frames
  uncovered went from 270,747 to 213,899 with no case worse, the scroll cases from 11,408 to 0, and the
  real-look overlays from 227,578 to 138,972 (lone toasts wholly uncovered from 340 to 98 of 580). The price:
  54 new notices over no toast on the overlays, each an animations-off toast's going within 20 s of the
  recording's end, while 16 false notices on the overlays and 32 on the scroll cases went.
- a7451ec, K11 (decision 1): a row in doubt is capped like a held row, 30 s from the last change that could
  have brought its toast (`came[r] + LIFE[1]`); `until[]` is gone, and a change with the page puts held rows
  in doubt. On the 7,614 earlier cases the frames uncovered went from 838,673 to 796,169 with none worse
  (long-page 37,296 to 26,904 and doubt-long 66,300 to 34,188, every frame left past 30 s), for 12,166 s more
  cover past the toasts, 174 more stacks covered over 30 s past their last toast (each at most 30.05 s) and 27
  more notices over no toast, all on the pip-edge recordings.
- c1de453 and 70dda52, K10 (decision 1): a toast read as appearing into rows a going emptied, then seen
  vanishing in the slot toasts come to, now puts its rows in doubt both ways, its cover kept back to the going
  and capped 30 s after the vanishing, and that vanishing counts as a change that may have brought a toast
  (70dda52's test). On top of K11: 796,169 to 768,992 frames (phantom-off 16,738 to 898, the phantom twins
  10,404 to 0, hover-off 933 to 0), for 20,524 s more cover, 20 more stacks over 30 s and 168 fewer notices
  over no toast.
- e4c6427 (§6.13): K12 kept as the owner's accepted limit, at this head 606 notices over no toast (3,814 s)
  on the pip-edge recordings, about 63 every 10 minutes of such video (t-f4a would leave 112, 2,584 s, but
  loses 646 frames in 2 spinner cases); the final check's P1-P7 stated or corrected, with their numbers; every
  bound re-measured. 9a10e7c gives the measures on 9,378 cases.

The twelve expectations the owner's first decision let change. K10's five changed ones still assert that the
toasts are covered (`bad` is empty), that the cover starts back at the going, and that it ends at the 30 s cap
or at the recording's end, no later. K11's six assert no start at the going: each asserts an end close to the
30 s cap from the change that could have brought the toast (row 9, which has no toast, a cover over no toast
to that cap), except row 7, which as the fourth round left it asserted only a floor and an end before its last
toast frame + 30 (the fifth round put back its 2.1 s bound for the goings it sees, below). The corpus' copies
of them were changed to allow the longer cover, but each bounds only the cover's end, 30 s after the last
toast frame (30.05 s for K10's): for K11's copies that is past the 30 s cap the tests assert and the rule
keeps, by 5.8-8.0 s for the six hidden goings of `fixers/follows` and by up to 13.0 s for the 51 hidden goings
of `fixers/going with the page` as it stands since the fifth round (the fourth gave all its cases 30 s).

| # | Conflict | Test | Old | New |
|---|---|---|---|---|
| 1 | K10 | autoBlurStack, 'Animations off: a change across empty rows in one frame alone is a toast appearing...' (its title now adds that where it was read appearing into rows a going emptied, in the slot toasts come to, it is read both ways) | `coversIn(r.found, 20, 35)` false; `coversIn(late.found, 43.03, 55)` false | `coversIn(r.found, 20, 35)` true and `r.end` close to min(40 + 30, 70); `coversIn(late.found, 16.3, 38)` and `coversIn(late.found, 43.03, 55)` true and `late.end` close to min(60 + 30, 90) |
| 2 | K10 | autoBlurStackCorpus, check4 lateOff | `coversIn(r.found, 16, 28)` false | true, and `r.end` close to 43 + 30 |
| 3 | K10 | autoBlurStackCorpus, new-long-gaps 'a toast 25 s after the push' | `coversIn(r.found, 27, 37)` false | true, and `r.end` close to min(52 + 30, 72) |
| 4 | K10 | autoBlurStackCorpus, new-anim-off 'a toast appearing in the emptied corner 20 s after the stack' | `coversIn(r.found, 18, 38)` false | true, and `r.end` close to min(43 + 30, 63) |
| 5 | K10 | autoBlurStackCorpus, new-top-right 'a toast into its emptied corner 20 s after it' | `coversIn(r.found, 18, 38)` false | true, and `r.end` close to min(43 + 30, 70) |
| 6 | K10 | autoBlurStack, the held rows a slot and a row high | | Unchanged: its toast vanishes above the slot toasts come to |
| 7 | K11 | autoBlurFound, 0014fc0's test of a last toast going with a change of the screen | every case's end before `lastToastFrame(toasts, 60) + 2.1` | a click, or a case ending 2.1 s or more late, ends at 12.3 + 30 or later, and every case before its last toast frame + 30; the fifth round put the 2.1 s bound back for its 85 seen goings (below) |
| 8 | K11 | autoBlurFound, 'A pushed stack follows its toasts however they differ or hide' | `r.end` before `r.last + over` | for the six hidden goings (came 12.3, 12.3, 20.3, 20.3, 18.5 and 14 s), `r.end` close to came + 30; the other cases unchanged |
| 9 | K11 | autoBlurStack, 'A stack's cover ending within 2 s...' | `run([], 60, flash).found` empty | an 'apart' case empty, and the flash found as [20 - 1/60, 20.5 - 1/60] and [20.5 - 1/60, 20.5 + 30] |
| 10 | K11 | autoBlurStack, a change in one frame across rows in doubt (the tray) | `tray.end` before `tray.last + 0.6` | `tray.end` close to 20 + 30 |
| 11 | K11 | autoBlurStack, 'Runs waiting for their stretch...' | `r.end` before `r.last + 0.6` | `r.end` close to 20.3 + 30, with a new case (C sliding out from 20.31 s, the page changing 20.35-20.38 s) that keeps `out.end` before `out.last + 0.6` |
| 12 | K11 | autoBlurStackCorpus, new-click | `r.end` before 20.4 + 0.6 | `r.end` close to 12.3 + 30 |

The round also added the phantom twin test and the test 'A row in doubt is covered up to 30 s from its
toast's coming...', both failing at b979e0d, and 70dda52's test; every mutant the fixer tried of the new
conditions (MOVEOWN, K10, K11 and K10's count of the vanishing) fails a test; two that the regression check
tried passed every test: K10 requiring the slot's exact last row (held since by 9d8fd09, below) and MOVEOWN's
half made strict (> for >=).

**The speech rule** (fix/w13-speech-r4, merged at 7dacfe1 on 2 December):

- 2278099, the final check's P1: tables.ts lists the separator words (dot, ডট, punto, डॉट, underscore,
  dash, hyphen, ড্যাশ, guion, guión) with how each is written. The name holds the word before "at" and up to
  3 more name words, said with no pause over 1.0 s, and separator words in any script join it without
  counting. The address is given from each name word of the hit, each start twice (its number words as said
  and in digits), 8 forms at most. Its price: a typed address that ends as the one said does is masked too
  ("smith.junior@gmail.com"). Its test fails without it and under each of 24 mutations.
- 0041307, the final check's P0: a domain written as one word (labels joined by dots, the last in the table)
  is a domain when the name follows a stop word. Without that condition Flown's docs read as speech give 10
  hits, test 133's limit, and the packages 108. Its price: "Contact jsmith at gmail.com" at a sentence's
  start gives no hit, and "The source code is available at github.com" is a false hit. Each of 8 mutations
  fails its test.
- c94dd7e: autoBlurSaidCorpus holds three vectors of the final family.
- 261b349: §7.2 and §7.3 state P2, P4-P9 and the five mutations no test holds as known limits, with their
  numbers, and give the corpus measures; runReadingsOf's comment says only tests use it. No rule changed.

On the 9,070 vectors with the final family, b979e0d's 813 / 1,674 / 974 became 792 / 1,650 / 951: 21 vectors
better, none worse. Test 133 stayed at 9 hits, the packages at 107 (162 read one file a recording) and test
134 at 0 on the UI and 5 on the docs. 239 of the 792 leaking vectors sit under a stated limit.

After the merges c3a7f43 corrected this report's test 133 note. At the merged head both typechecks,
`i18n:check`, the build, the 56 auto-blur unit files (841 tests) and the full vitest (670 files, 8,892
passed, 8 skipped) passed, and so did A16 toasts (928 of 928 item-frames), A16 toast-push (922 of 922), A7
and A13. On the 9,378 stack cases 898,686 frames were left uncovered, against 1,025,215 at b979e0d, 1,271,611
at d14590e and 1,862,304 at 1907446, with no case worse than at any of them.

### The regression check and the fifth fix round

A checker for each rule then read c3a7f43: it ran the corpus on it against b979e0d and 1907446 case by case,
read each commit of the fourth round and probed its boundaries, compared the tests and the corpus'
expectations with b979e0d's, and checked that each added test fails without its change. No corpus case or
vector was worse, and every changed expectation was one the owner's decision named. It found:

| Rule | Severity | Problem | How it was settled |
|---|---|---|---|
| Stack | high | MOVEOWN made a toast-sized pop-up kept open in the corner while the page scrolled (a tray flyout, a download panel, a chat card) a notice, so a toast appearing over it, or sliding in as it closed, was read as its going and never covered: on 336 probe cases, 12,964 of 61,920 toast frames uncovered in the 168 with a scroll, against 9,067 at b979e0d, 31 cases worse | Fixed in the fifth round |
| Stack | high | 0014fc0's going-with-the-page test (row 7 above) had lost its 2.1 s bound for the 85 of its 136 cases whose going is seen, which the owner's decision did not need, and so had its corpus copy | Fixed (9881889, the test; the fifth round restored its corpus copy too, outside git) |
| Stack | medium | A pop-up kept open in the corner while the page scrolls is a notice over no toast: 45 (672 s) on the 24 ten-minute pop-up pages with their scrolls' moves in the look data, about 1.9 every 10 minutes, against 14-34 at b979e0d; decision 8 allows 1 | Stated |
| Stack | medium | K10's one row of slack at the slot toasts come to was held by no test or corpus case; without it the phantom twin goes uncovered again where the tray's badge lights under the first toast (1,795 frames) | A test (9d8fd09) |
| Speech | high | A number, card, phone or ID number, listed name or password said just before "at" and a site written as one word became the address's name, and the larger email hit dropped its own hit, so it stayed readable wherever typed: 14 vectors with 35 typed copies, 120 generated with 264, and 2 listed names, all masked at b979e0d | Fixed (eb5e3d3) |
| Speech | low | No test holds what the one-word-domain rule does when the name is the transcript's first word: "jsmith at gmail.com is my email" opening a recording gives no hit, and §7.2 did not say so | Open: no test holds it; §7.2 states it as a known limit since 09b6dbc |

**The fifth fix round** (merged at f168186 and ee5daa4 on 3 December, 05:12):

- The stack (fix/w13-stack-r5). cd1e9a1: a toast arriving in a notice's box as the notice goes, the box
  quiet in the frame after the going, is an appearance of its own; a going in one frame, or right after a
  change across the box (80% or more of its tiles changed by regions not its own), is read both ways; those
  second readings, toasts appearing at once as a notice goes, and goings right after the page are readings
  in doubt, covered at most 30 s when pushed. 9e5fdd3 and 6651259 hold its conditions by tests and widen the
  both-ways reading to whatever went and whatever follows. 0e6be87 tries a toast appearing at once over fewer
  of a going's rows only when its top row lies in the box (unless the box is a reading in doubt), which
  removed a notice over no toast cd1e9a1 had added (a chat card opened over a tray flyout on a page without
  toasts). 5b0e096 holds the one row of slack of a going spanning the box by a test, 0ef07d5 states the
  pop-up trade beside K12 and K10's one-row bound, c030e7a re-measures, and 1684e29 gives §6.13's figures for
  the probe as the regression check counted them (336 cases, 9,067 frames at b979e0d) instead of over all
  three of its probe files (360 and 9,786). On the pop-up probe the frames uncovered went from 12,964 to
  5,100 with a scroll and from 11,847 to 3,626 without (11,847 at b979e0d too), no case above the lesser of
  b979e0d and 1907446; on a probe of a flyout sliding down out of view, from 6,319 to 715. The price: where a
  lone toast vanishes at once, the emptied corner stays covered until a change there, at most 30 s a cover,
  which on 100 phantom probes is 641 s over no toast in 40 (at most 51.2 s in one), against 57 s in 4 at
  c3a7f43 and 10.6 s in 2 at b979e0d.
- The speech rule (fix/w13-speech-r5). eb5e3d3 changes two lines of said.ts: a hit inside a larger one is
  dropped only when neither is an email, and an email said aloud has a group of its own, so a password said
  in the same words keeps its own private bleep. 0faa0e8, 65f9fe7 and 2793e40 change only text. The
  regression check's 136 vectors joined the corpus' final family; their 568 readable typed copies went to 0,
  with no false hit. The price, stated in §7.2: Review lists two items over the same words (deleting the email
  keeps the other), and the address reading also bleeps "at", the site and up to 3 words the name takes
  before the number, as it has since the fourth round (273 may-words on these 136 vectors at 261b349, 7dacfe1
  and the head, against 4 at b979e0d; at most 5 in a vector).

At the merged head ee5daa4 both typechecks, `i18n:check`, the build, the 56 auto-blur unit files (861 tests)
and the full vitest (670 files, 8,912 passed, 8 skipped) passed, and A16 toasts, A16 toast-push, A7, A13 and
A1 passed, each alone. Two of the round's commit messages, which cannot be amended, say what is not so:
cd1e9a1 that it added no notice on recordings without toasts (0e6be87 removed the one it added, and says so),
and 9881889 that the fourth round's assertion passed under the regression check's mutant, where it failed 3 of
136 cases. The 360 pop-up cases and 9,786 frames at b979e0d that cd1e9a1, 6651259 and 0e6be87 give count all
three of the regression check's probe files; the check and §6.13 (since 1684e29) count its two finer files,
336 cases and 9,067 frames. Both counts give 12,964 and 11,847 frames uncovered with and without a scroll
before the round and 5,100 and 3,626 after, so neither count is wrong, though 1684e29's message calls the
first one wrong.

### The corpora at the head against every earlier version

On 3 December the stack corpus was run on the head and on every earlier version of its rule (each version's
`notices.ts`, with the head's `look.ts` and `protocol.ts`, as the corpus harness takes them), and the speech
corpus on the head and, from exports of their source trees, on 1907446 and b979e0d; its other versions are its
runs of 2 December, each in a throwaway worktree at its commit (eb5e3d3 in its fixer's worktree). All ran on
the same cases. The head's results equal the fifth round's merge case by
case (none of 12,110 stack cases or 9,206 speech vectors differs), and those of 1907446 and b979e0d equal their
stored runs.

The stack corpus now holds 12,110 cases written and 10,102 distinct, with 11,086,549 toast frames, in 28
families: the 23 above, `new-after-stack` (the builder's 144), `check-r1` (623 written, 473 distinct),
`check-r2` (502, 462), `check-r3` (608, 602 beside the rest) and `final` (3,720 written, 2,464 distinct: the
final check's 1,968 and the regression check's 496). Since the fifth round, cases whose look data differ only
in their moves count apart, as a move now counts against a notice, so `a16-real` holds 5 distinct cases and
`no-toast-real` 51. The tables count distinct cases. The speech corpus holds 9,206 vectors in 23 families: the 18
above, `judge` (11), `check-r1` (525), `check-r2` (71), `check-r3` (84) and `final` (191: the final check's 55
and the regression check's 136).

**The stack**, oldest version first. "Stacks over 30 s" are stacks covered more than 30 s past their last
toast; "notices over no toast" are notices that overlap no toast in any frame, on recordings with toasts too;
the expectations are what the round that wrote a case asserted.

| Version | Frames uncovered | Cases leaking | Cover past the toasts | Stacks over 30 s | Notices over no toast | Expectations failed |
|---|---|---|---|---|---|---|
| 427b1d4, the first notice rule (part P4's merge, 23 November) | 8,243,449 | 9,298 | 61,151 s | 1 | 5,002 (15,399 s) | 2,893 |
| 0fb0616, the tree the review read | 7,376,799 | 9,102 | 48,742 s | 0 | 1,655 (10,348 s) | 2,818 |
| f50145f, the review's fixes | 1,705,724 | 4,141 | 304,483 s | 2,875 | 729 (17,069 s) | 1,304 |
| 8473d3a, the first check's fixes | 1,805,821 | 4,487 | 130,207 s | 206 | 1,017 (20,136 s) | 1,197 |
| 63ed6a9, the second check's | 2,334,133 | 5,151 | 49,140 s | 21 | 1,600 (33,737 s) | 1,517 |
| 1907446, the third check's: the counting rule, the lead before the rebuild | 1,900,446 | 4,528 | 59,189 s | 87 | 1,278 (29,233 s) | 1,247 |
| `1907446+fxF-partial-11`, the fourth check's patch, never committed | 1,815,589 | 4,382 | 52,863 s | 84 | 1,244 (29,462 s) | 1,125 |
| 36bb007, the rebuilt rule merged | 1,651,917 | 3,626 | 51,127 s | 66 | 6,026 (44,195 s) | 1,163 |
| 5593433, round 1 | 1,328,475 | 3,457 | 62,276 s | 102 | 1,764 (22,559 s) | 1,051 |
| d14590e, round 2 | 1,310,600 | 3,334 | 62,849 s | 109 | 2,768 (25,974 s) | 1,002 |
| b979e0d, round 3, the final check's tree | 1,059,273 | 2,948 | 59,942 s | 108 | 2,774 (26,004 s) | 724 |
| c3a7f43, the fourth fix round | 931,237 | 2,772 | 91,508 s | 301 | 2,755 (30,059 s) | 608 |
| ee5daa4, the fifth, the head | 857,171 | 2,681 | 93,299 s | 317 | 2,772 (29,938 s) | 607 |

- The head leaks the fewest frames and cases of any version. Case by case, no case leaks more at the head than
  at 0fb0616, 63ed6a9, 1907446 or any later commit. It leaks more than 427b1d4 in 332 cases written
  (248 distinct; 92,523 frames in the 332, 73,618 in the 248), than f50145f in 17 (4,680 frames), than 8473d3a
  in 14 (3,511) and than the fourth check's patch in 12 (2,799). These are older trades: in every one of them
  0fb0616, 63ed6a9, 1907446 and every later commit leak at least as much as the head. Against 427b1d4 they are
  96 lone toasts clicked open 3-20 s after they came, 84 of the final check's cases, 59 random sessions,
  39 toasts a scroll hides, 34 opaque copies of such cases and 20 others; against the other three, the same
  12 stacks over a list highlighting under the pointer (half of `check-r2`'s 24 such cases), with 5 random
  sessions more against f50145f and 2 against 8473d3a.
- Of the head's uncovered frames, 572,772 are in stacks no notice ever held, 119,656 come before the first
  notice holding their stack starts, and 164,743 after its cover ended.
- The price is cover: 93,299 s past the stacks' toasts, against 59,942 s at b979e0d and 59,189 s by the
  counting rule, and 317 stacks covered more than 30 s past their last toast, against 108 and 87. Of the 317,
  209 run at most 30.05 s past it (a toast in doubt, one read vanishing in doubt both ways, or a going's second
  reading, covered 30 s from a change seen at the first analysed frame after the last toast: the owner's first
  decision and the goings read both ways). Another 68 run at most 52 s: in 62 a change after the last toast
  could have brought another, and in 6 a picture-in-picture video opening at once with animations off is read
  as a toast appearing. The last 40 are on the 48 busy pages whose corner content recurs, followed to the end
  of the recording (at most 582 s).
- The head fails 607 expectations: none that b979e0d, c3a7f43 or d14590e passes, and 6 that 1907446 passes
  (the busy-chain cases' `endWithin 60`, as at the fifth round's merge). They are cases of the limits below:
  tall toasts 268, the picture-in-picture videos 91 (notices over no toast, or covers past 30 s), toasts shown
  or in doubt past 30 s 76, check 2's pushes behind a page changing every 3 s (28) or every 10 s (7)
  35, toasts showing when the recording starts 32, the still bursts 18, toasts in the recording's last 2 s
  16, and 71 in ten smaller groups.
- Decision 8 (at most one false notice per 10 minutes) on the recordings without a toast: none on the real
  recordings (51 distinct look data) or on the 240 minutes of pages without a pop-up, with their scrolls'
  moves in the look data or not, but more than one per 10 minutes on several kinds of made recording. Two rose
  with the rounds: K12, 606 (3,814 s) on the 24 recordings of 305 s with a picture-in-picture video open four
  minutes, 479 (1,825 s) on the 12 whose motion reaches the window's right edge and 127 (1,989 s) on the
  12 whose motion is anywhere in it, about 63 every 10 minutes of the video and 50 every 10 minutes recorded
  (accepted by the owner; none at 0fb0616, 72 at 1907446, 653 at b979e0d); and the pop-up kept open in the
  corner while the page scrolls, 45 (672 s) on the 240 minutes of pages with corner pop-ups the user opens,
  about 1.9 every 10 minutes, in each of the three readings of their scrolls' moves (13, 33 and 18 at 0fb0616
  and 14, 34 and 19 at b979e0d, when any move overlapping a notice counted against it; 44 or 45 at every
  version since 0fb0616 without the moves in the look data). The others are above it at 0fb0616 and at every
  version measured since: 63 (5,272 s) on `check-r2`'s 12 ten-minute pages where a chat widget opens and
  closes 11 or 12 times, or a tray flyout 12-16 times, over a page scrolling every 3-9 s, about 5.3 every
  10 minutes (55 at 0fb0616 and 25-122 at the versions since), and none on its 12 more whose chat widget
  redraws its messages at once; 31 (506 s) on `new-after-stack`'s 24 busy ten-minute pages with pop-ups the
  user opens and no stack, about 1.3 every 10 minutes; 14 (262 s) on 18 recordings of a picture-in-picture
  video in the corner (87 minutes), each the window closing within 30 s of the recording's end, about
  1.6 every 10 minutes (12 at 0fb0616 and 14-182 at the versions since); and on `new-distractors`' one-minute
  recordings, 14 (31 s) in each of two where taskbar icons under the toasts' column flicker for 0.2 s every
  2 s, 1 (16 s) in one with a video playing in the column, and 1 (8 s) in each of two where a chat widget's
  card opens above its bubble for 8 s. Long after a stack, on the 960 minutes of `new-after-stack`'s pages
  with one, 6 more than on the same pages without it (325 s), 3 with animations on and 3 with them off: in
  each run the 24 with pop-ups get 34 (579 s with animations on, 758 s with them off) against their 31 (506 s)
  with no stack.

**The speech rule**, oldest version first, on the 9,206 vectors. "Neighbours bleeped" are words the words
cannot tell from the secret's (a number word a digit may be, an address's "at" and site); "past the item" are
words that must not be bleeped, bleeped; "safe texts" are texts whose numbers no secret says alone.

| Version | Vectors leaking | Words heard | Typed copies readable | Hard / soft false hits | Neighbours bleeped | Past the item | Safe texts masked |
|---|---|---|---|---|---|---|---|
| 0fb0616, the tree the review read | 5,723 | 8,177 | 14,706 | 21 / 10 | 4,175 | 48 | 0 |
| f50145f, the review's fixes | 5,441 | 12,695 | 14,494 | 84 / 19 | 1,343 | 489 | 0 |
| 8473d3a, the first check's fixes | 5,084 | 6,435 | 13,318 | 72 / 17 | 2,467 | 758 | 0 |
| 63ed6a9, the second check's | 4,984 | 4,872 | 13,168 | 72 / 23 | 3,383 | 758 | 0 |
| 8afdc25, the third check's | 4,611 | 4,812 | 12,171 | 72 / 23 | 3,406 | 758 | 0 |
| 1907446, the fourth check's, the lead before the rebuild | 3,664 | 4,706 | 9,849 | 72 / 23 | 3,523 | 758 | 2 |
| 7fc55f1, design A | 1,297 | 2,775 | 1,916 | 70 / 19 | 4,520 | 825 | 5 |
| a66be66, design B | 1,088 | 2,116 | 1,735 | 75 / 19 | 3,987 | 836 | 3 |
| 33ee896 and 69583c4, the build and its merge | 1,378 | 2,043 | 3,278 | 70 / 19 | 4,538 | 801 | 4 |
| e1abce4 and ddd786c, round 1 | 913 | 1,907 | 1,300 | 16 / 19 | 4,542 | 57 | 4 |
| ff52b6e and d14590e, round 2 | 861 | 1,739 | 1,108 | 17 / 19 | 4,543 | 58 | 4 |
| a034c0d, 641cc74 and b979e0d, round 3 and the final check's tree | 814 | 1,676 | 975 | 17 / 19 | 4,543 | 58 | 10 |
| 261b349 and 7dacfe1, the fourth fix round | 928 | 1,650 | 1,519 | 17 / 19 | 4,812 | 58 | 10 |
| eb5e3d3 and ee5daa4, the fifth, the head | 792 | 1,650 | 951 | 17 / 19 | 4,812 | 58 | 10 |

- Each version is measured on families written after it too. The build leaks more here than design A: the
  first check after the rebuild wrote 525 vectors, 444 of them the build's leaks (hesitations inside a pair,
  mostly), which the first round fixed. The fourth round's row leaks more than b979e0d's (928 vectors and 1,519
  typed copies against 814 and 975): the regression the regression check found, whose 136 vectors the corpus
  now holds, and which the fifth round fixed.
- Case by case, no vector leaks more at the head than at 8473d3a or any later version. It leaks more than
  0fb0616 in 1 vector (check 4's "Now enter the code. Step two. 60. 98, 10 and then press enter", which 0fb0616
  took whole with "two") and more than f50145f in 73: 24 under the 2.0 s pause cap, 36 codes said in pairs
  with a comma, semicolon or colon after the first pair, 11 of check 4's sentences and 2 of check 2's.
  f50145f's pairs rule took any pairs after a code word for a code, which the first check found taking times,
  prices and ratios for codes too ([16]).
- 239 of the head's 792 leaking vectors sit under a limit §7.2 or §7.3 states; the other 553 are listed under
  *Known leaks* below.
- Text read as speech: test 133 (Flown's docs) gives 9 hits at the head, its limit 10 (10 at every version
  before the first round after the rebuild); the README and changelog files of the installed packages give 107
  (96 before the third round's fixes and 97 at 1907446; the third round's 11 more are the value of `password:`
  in code samples), and read one file a recording 162 (176 at 1907446). Test 134 gives 0 hits on the English
  UI and 5 on the docs (35,941 lines, 1.4 per 10,000 lines, its limit 2) at every version; since 90fd2b2 added a
  line to the release notes, it reads 35,942 lines of docs, with the same 5 hits.

### Stated caps

The stack (§6.13):

- A notice is a box 12-35% of the frame's width or 352-840 px wide, 5-35% of its height, its right edge within
  3% of the frame's and its top or bottom within 15% of the frame's, living 2-30 s.
- A row held or in doubt is covered until it is emptied, and at most 30 s from the last frame of the change
  that brought its toast.
- A stack's cover ends at most 30 s after the last change in its column that could have brought a toast, and a
  toast that came unseen is covered from at most 30 s before the change that shows it. That bounds no stack's
  length: corner content that recurs within 30 s (a chat widget's list redrawn with each message, a flyout
  sliding up) keeps a stack followed while it recurs, on the corpus' busy pages to the end of the recording.
- A push's start is looked for 0.5 s before its move shows; a cover is at most two tiles wider on each side
  than its toast.
- A going read both ways, and a toast appearing at once as a notice goes, are readings in doubt, covered at
  most 30 s when pushed; a lone notice's going in one frame keeps the emptied corner covered until a change
  there, at most 30 s.

The speech rule (§7.2-7.3):

- A run ends at a pause over 2.0 s or at a word that says no digit and is no filler.
- A tens number and a ones word are read both ways where a mark, a new caption, a filler or a pause over 0.5 s
  comes between them: every combination of up to three such pairs, and with more, all one way and all the
  other.
- A reading is at most 20 digits: a code 4-8, a card 13-19, a phone 7-15, an ID 6-20. A label counts within
  the 12 words or 10 s before a run.
- A hit covers only the number words and fillers of one run that a reading holds; a number's typed forms are
  the run's digits or stretches of 4 to 20 of them.
- A password is up to 6 words after its word, ending at a pause over 1.0 s or the sentence's end.
- An email's name is the word before "at" and up to 3 more name words said with no pause over 1.0 s, separator
  words not counted; an address gives at most 8 forms; a domain written as one word counts only after a stop
  word.

### Known limits

Every problem the final check left open, with its numbers at the head where the corpus measures it, and what
the last two rounds added.

The stack:

- **Tall toasts** (the final check's P1). A toast taller than 35% of the frame's height (one with a picture, a
  reminder with its buttons: about 240-340 px at 100%, so from 240 px at 1080p and 150%) is never a notice, and
  a toast pushing it is covered only from its own arrival. Of the final check's 384 cases of toasts 200-340 px
  tall, 182 leave 46,158 of 111,744 toast frames uncovered (48,258 at the final check); `check-r3`'s
  tall-first cases leave 60,114 in 86 more. No rule was found: 45% for a box that slid in from the frame's edge
  loses toasts in five random sessions.
- **A push the page partly hides** (P2) is covered only from 0.5 s before its move shows: 4,770 frames in 76
  cases at the final check. A 1.5 s look-back covers them, worse in no case, but was not applied: by the
  owner's third decision the rarer leftovers are known limits.
- **Conditions no test holds** (P3). Four change the corpus' covers when moved: the taller toast's push seen
  still for two analysed frames, the stack's direction read from the push alone, the next toast's slide-in
  strip from more than two tiles in, and (since the fifth round) a going read both ways after a change across
  80% of its box's tiles. §6.13 gives what moving each costs, with the bounds no case tells apart.
- **A toast in the recording's last 2 s** (P5) is never covered, as it lives less than a notice's shortest
  life: 592 frames in 16 cases.
- **A tall toast pushed about a third of a second after it came** (P6): both toasts go uncovered and their
  slide-outs become covers over the emptied corner: 11,896 of 12,321 frames in 18 cases, and 211 s of cover.
- **A taskbar clock or badge** changing under a lone toast as it goes, at 4K and 1440p at 150% (P7), reads as
  a taller toast's push: 30 s over the emptied corner in each of 3 cases.
- **Right-to-left Windows** (not verified): if Windows with an Arabic or Hebrew display language shows its
  toasts at the bottom left, none is found there.
- **K12, accepted by the owner on 2 December**: a picture-in-picture video whose motion reaches its window's
  right edge is taken for toasts sliding in: 606 notices over no toast (3,814 s) on the 24 recordings of 305 s
  with such a video open four minutes, 479 where its motion reaches the window's right edge and 127 where it
  moves anywhere in the window, about 63 every 10 minutes of the video (50 every 10 minutes recorded), against
  decision 8's one; none at 0fb0616. The user deletes them in Review. The stricter rule (t-f4a) leaves
  112 (2,584 s) but loses 646 frames in 2 cases.
- **A pop-up kept open in the corner while the page scrolls** (stated after the regression check) is a notice
  over no toast: 45 (672 s) on the 240 minutes of pages with such pop-ups, in each of the three readings of
  their scrolls' moves, about 1.9 every 10 minutes against decision 8's one (44 or 45 at every version since
  0fb0616 without the moves in the look data). Counting every overlapping move against a notice, as before the
  fourth round, leaves 14, 34 and 19 of them in the three readings (13, 33 and 18 at 0fb0616) but leaves the
  toasts on screen while the page scrolls uncovered.
- **Other made recordings without a toast**: notices over no toast come more often than decision 8's one per
  10 minutes, at 0fb0616 and at every version measured since. A chat widget opened and closed 11 or 12 times,
  or a tray flyout 12-16 times, over a page scrolling every 3-9 s: 63 (5,272 s) on 12 ten-minute pages, about
  5.3 every 10 minutes (none on 12 more whose chat widget redraws its messages at once). Pop-ups the user
  opens on 24 busy ten-minute pages with no stack: 31 (506 s), about 1.3. A picture-in-picture window closing
  in the corner within 30 s of the recording's end: 14 (262 s) on 18 recordings of 87 minutes, about
  1.6. Taskbar icons under the toasts' column flickering for 0.2 s every 2 s: 14 (31 s) in each of two
  one-minute recordings (1080p 100% and 1440p 150%); a video playing in the column, 1 (16 s) in one minute; a
  chat widget's card opening above its bubble for 8 s, 1 (8 s) in each of two one-minute recordings. They are
  made recordings, not settled: decision 8 is checked with real recordings on the reference PC (*What needs a
  person*), and where pop-up false hits come more often than one per 10 minutes there, the default turns off
  (§6.13).
- **The emptied corner after a toast vanishing at once** (the fifth round's price): covered until a change
  there, at most 30 s; on 100 probes of a toast vanishing at once and another appearing in its slot later,
  641 s of cover over no toast in 40, at most 51.2 s in one (57 s in 4 before the round).
- **Toasts shown past 30 s**: alone, no notice at all (44,496 frames in 24 cases); held or in doubt in a stack,
  covered 30 s from their coming and not after (26,904 and 34,188 frames in 24 cases each, every one past 30
  s); with animations off, a toast appearing in the slot of a replaced toast and shown past 30 s, 898 frames
  in 4 cases, each past 30 s.
- **What still surroundings miss**: a notice appears only from still surroundings, so a first toast or a push
  the page hides, a lone toast clicked open (one region with the page as it goes), a toast the pointer crosses
  from before the push and a toast a busy widget behind it keeps changing are not found, and toasts already
  showing when the recording starts are not found either (their numbers are under *Known leaks*).

The speech rule:

- **"One-time password" with pairs after it and no "is"** (the final check's P2): no code's value. 3 vectors,
  12 words heard, 9 typed copies readable.
- **Conditions no test holds** (P3): five mutations pass every test: the password run lookup's
  `r.first <= k`, the 4-digit floor of a password's digit forms either way, a colon before closing quotes or
  brackets read as "is", and repeated signs ("==").
- **Phone words outside the table** (P4): a number given with "reach me at", "text me at", "ring me on" or
  "ping me at", or a US social security number as "my social", gives no hit: 6 vectors, 38 words, 25 typed
  copies.
- **A password typed otherwise than it was said** (P5): a filler after "is", a number in words, words typed
  joined keep the typed copy readable: 5 vectors, 9 typed copies.
- **A word of punctuation only inside a number** (P6), as an edited or imported caption may have it ("my PIN is
  48 — 29"), ends the run: 5 vectors, 17 words, 15 typed copies.
- **A password's four digits or more mask that number in every text of the video** (P7, a cost): "Released in
  2024" masked where a password said 2024: 6 safe texts on 2 vectors.
- **"The CVV code is one two three"** (P8) is no CVV's value: 2 vectors, 6 words, 6 typed copies.
- **Top-level domains outside the table** (P9): .de and .ca give no hit, and .com.au leaves "dot au" heard: 3
  vectors, 12 words, 3 typed copies.
- **The one-word domain's stop word** (the fourth round's price): "Contact jsmith at gmail.com" at a sentence's
  start gives no hit, and "The source code is available at github.com" is a false hit. Open since the
  regression check: such an address as the transcript's first words ("jsmith at gmail.com is my email" opening
  a recording) gives no hit, and so does one said after Bangla, Hindi or Spanish words, as the stop words are
  English only; no test holds either, and §7.2 states both since 09b6dbc.
- **Two Review items over the same words** (the fifth round's price): a number, listed name or password said as
  an address's name keeps its own hit beside the email's, so deleting the email keeps the other; the address
  reading also bleeps "at", the site and up to 3 words the name takes before the number, as it has since the
  fourth round (273 words on the regression check's 136 vectors, against 4 at b979e0d; at most 5 in a vector).
- **The run's own caps**: a number paused over 2.0 s is two runs (210 vectors, 527 words heard, 666 typed
  copies); a card said in single digits with no mark between them and more digits after it has no reading (4
  vectors, 64 words, 16 typed copies); a label said after its number ("Step two: 482913 is the code.") is no
  label (1 vector).

### Known leaks

**The stack** at the head leaves 857,171 of 11,086,549 toast frames uncovered in 2,681 cases, by family:

| Family | Frames uncovered | Cases | What leaks |
|---|---|---|---|
| random sessions (`random-fxE`, its scaled copies, `random2`: 3,800 cases) | 404,729 | 1,237 | 214,063 in stacks no notice held (a first toast or push a changing page hides), 104,821 before the first notice, 85,845 after the cover ended |
| `check-r3` | 176,370 | 206 | tall toasts pushed 60,114 (86 cases); a lone toast shown 35-90 s 44,496 (24); toasts in doubt past 30 s 34,188 (24) and held past it 26,904 (24: 16 with a scroll across them, 8 with the page still), every frame past the cap; toasts showing when the recording starts 6,064 (32); a busy widget behind the slot from before the first toast 3,706 (12); K10's phantoms shown past 30 s 898 (4) |
| `final` | 143,217 | 923 | toasts laid over the real recordings' look data 71,631 (633 of 980 cases; 120,699 at b979e0d) and with their moves 5,589 (45); tall toasts 46,158 (182); the still bursts 11,896 (18); toasts over a pop-up open in the corner 7,292 (28 of 348); toasts in the last 2 s 592 (16); a 5120 px stack with animations off 59 (1) |
| `new-click` | 54,624 | 96 | lone toasts clicked open 3-20 s after they came, their going one region with the page |
| `new-scroll` | 23,113 | 90 | toasts whose arrival, going or push a scroll hides |
| `new-distractors` | 16,145 | 17 | toasts beside a back-to-top button, a chat bubble's badge, the pointer or a video in or beside the column, changing as they come and go |
| `check2` | 14,014 | 41 | pushes behind a page changing for 0.6 s every 3 s (28 cases) or for 0.2 s every 10 s (7), behind a scroll bar or a side panel changing for 0.3 s every 3 s (5), and a single toast clicked open (1) |
| `opaque` | 9,105 | 17 | opaque copies of toasts a scroll hides (14) or beside a changing distractor (3) |
| `check3` | 7,559 | 16 | toasts living 60 s (2 cases, 5,229 frames), and stacks on a chat page changing for 0.6 s every 7 s (14) |
| `check-r2` | 7,103 | 29 | a list highlighting under the pointer behind the stack 2,799 (12); three toasts stacked past 60% of the frame's height 2,376 (9); the pointer or a widget changing the slot from before the push 1,688 (6); opaque 240 (2) |
| `check-r1` | 898 | 4 | a lone toast replaced at once in its slot by a newer one, uncovered until it slides out 5 s later |
| `a16-real` | 276 | 2 | A16's toasts in their 2 s render: two toasts seen about 1.1 s each, less than a notice's shortest life; the same at every version from f50145f on (860 frames at 0fb0616) |
| `check4` | 18 | 3 | a toast coming 0.3 s after another (6 frames each) |

**The speech rule** at the head leaks in 792 of 9,206 vectors (1,650 secret words heard, 951 typed copies
readable). 239 sit under a stated limit: 210 under the 2.0 s pause cap (527 words, 666 typed copies) and 29
under the limits above. The other 553 sit under none:

- 412 (674 words heard, no typed copy readable): a code split by a break next to a number written in digits
  of four digits, as "my PIN is 4829. one three" or "my PIN is 48. 2913", where the code is 482913. The four
  digits are bleeped as a code, and the one or two numbers across the break are heard. 282 are in English,
  every break but the 2.0 s pause; 130 are in Bangla, Hindi and Spanish.
- 72 (180 words, 108 typed copies): a code said in pairs with a comma, semicolon or colon between them. "my PIN
  is forty eight twenty nine, thirteen" leaves "thirteen" heard, and "my PIN is forty eight, twenty nine
  thirteen" gives no hit.
- 45 of check 4's 3,998 generated sentences (89 words, 88 typed copies): 40 are a code written in digits right
  after a label ending in a number word, 38 of them as two pairs ("Here is the code for step two... 21. 74",
  "use backup code number two 97 41"), with no hit.
- 22 of the generated fillers (22 words): a filler between a number written in digits and the rest of the
  code ("the code is 4829 um 13").
- 2 of check 2's (8 words, 4 typed copies): pairs said as a sentence of their own after the code word's
  ("Enter the code. Forty eight twenty nine."), with no hit at any version since the rebuild.

### The verification of the head

On 3 December two verifiers ran every check again on ee5daa4, the code's head until the mirror commit, on
the machine that verified 0fb0616: one the static checks, the unit tests, the native builds and tests, both
corpora, the English guard and the auto-blur end-to-end file; the other every other end-to-end file, and
Find's speed against 0fb0616 itself, built in a throwaway worktree. Each end-to-end file and each timed run
ran alone, through the lock, without `TMPDIR`. Nothing failed for a reason in the code, so no fix and no
commit came from them.

- **Static checks.** Both typechecks clean, also run fresh without their build info (22.4 s and 18.3 s);
  `npm run i18n:check` passes with 5,783 English messages in 26 namespaces (0fb0616's 5,782 and [26]'s
  `privacy.copies.notCovered` with its meta); `npm run -s build` passes; `npm run notices -- --check` is up
  to date (753,403 B).
- **Unit tests.** The full vitest run (`--maxWorkers=2`, private `TMPDIR`): 670 files, **8,912 passed, 8
  skipped, none failed**, in 366 s (664 files and 8,640 passed at 0fb0616); the 56 `autoBlur*` files hold
  861 tests.
- **Native.** `node scripts/build-native.mjs --require` exits 0 (3 min 21 s, `ssw-ocr.exe` rebuilt from its
  source), the two budgets it checks met (`OCR_BUDGET` for `ssw-ocr.exe`, `LLM_BUDGET`'s installed size for
  `ssw-llm.exe`); `ssw-ocr.exe` is 16,328,192 B installed and 4,088,606 B at brotli
  11, its imports exactly `OCR_IMPORTS`. The host helper, built as build-native builds it, was already up to
  date with its source (`native/ocr` last changed at 18e488a, 25 November), and `native/bin` holds no host
  `ssw-ocr` (its one host helper is the `ssw-speech` built on 23 November). `npm run test:native`: 2 files,
  13 tests pass. The helper's Rust tests: 26 unit tests pass (21 at 0fb0616; new are [12]'s
  `time_paused_does_not_count_against_the_limit` and [15]'s four in `follow.rs`),
  and the CLI tests pass 30 of 32, R8 and R10 ignored as Windows only (415.8 s; 484 s at 0fb0616).
- **The English guard**, alone in compare mode after a warm-up launch: **passes** (85 s), so no text, box or
  picture on its tour differs from the baseline re-recorded at integration; A17 passed again in the whole
  auto-blur run. The tour (`tests/e2e/uiTour.cjs`, last changed at 577ebcc on 16 November), the guard and
  its baseline are as at 0fb0616: no tour change was needed, and none was made.
- **The corpora**: above. At the head each gives what the fifth round's merge gave, case by case.

**`auto-blur.e2e.cjs`**, run whole once on the head's build with its host helper through `SSW_OCR_HELPER`
and the pinned models through `SSW_OCR_MODELS`: **all 56 cases pass** (1,757 s), the 52 of 0fb0616's run
and four A16 cases added since, so no case needed a run alone. Against 0fb0616's run on this machine:

| Case | At the head (3 December) | At 0fb0616 (24 November) |
|---|---|---|
| The whole file | 56 cases pass, 1,757 s | 52 cases pass, 2,206 s |
| A1 | Find 20 s (the scan 18.66 s: 8 units, 293 lines, 98 covers, no read failed, nothing not followed); 20,495 of 20,495 item-frames covered, 8.6% of a frame on average (90th percentile 7.6%, at most 72.6%); Review 84 rows, 14 to check; the export's 1,800 frames identical over the two recordings, byte-identical | Find 27 s (the scan 24.7 s), the same counts; 8.6% (90th percentile 7.4%, at most 72.6%); the same Review and export |
| A2 (11 routes), A2 control, A2a, A2b, A2c, A2d raw frames, A2f, A2g (2) | pass: every output identical over the two recordings; without covers the control's three routes (MP4, the thumbnail and the export dialog's preview, the guide's pictures) differ | the same |
| A2d WebCodecs | passes: 0.000% of a secret's pixels off its cover's fill in either output | the same |
| A3 | passes: the outputs made with Peek and Listen on identical; the 440 Hz tone 0.00000 under the private bleep against 374.6 before it | the same |
| A7 | passes: two private bleeps (the card and the code); no digit of them in the captions, the Spanish translation, the SRT and VTT sidecars, the chapter names, *Copy chapters*, the per-chapter files' names, the name the save dialog offers ("Spoken ••••••.mp4") or the AI requests | passes, without *Copy chapters* and the file names, which A7 checks since [1] |
| A13 | passes: 13.3% of a frame on average | 13.4% |
| A21 | passes: 100 rows kept by keyboard in 1.3 s and in 4.5 s (the case logs the time and sets no limit) | 2.1 s and 1.9 s |
| A4-A6, A8-A12, A14, A15, A17 | pass, with the same results | pass |
| A18 | passes: *Wait for Find* keeps Export disabled until the results are in, Find covers every planted item and the export shows every cover; *Stop Find and export* stopped Find with 0 covers (line 28 of `ab-whole.log`), so its export check judged nothing | the same, 0 covers on the Stop run too |
| A19 | passes: 14 covers saved on leaving during Find, there when reopened | passes, 8 covers (how many depends on how far Find got when the editor was left) |
| A20 | passes: the clip's 1,145 frames and the duplicate's 1,800 identical over the two recordings; the offer's line counts the 2 copies that have the covers | passes, the line counting only the 1 copy main wrote, as [26] found |
| A16's ten tracking cases | all pass: list-scroll 1,564/1,564 (14.4%), flick-scroll 13,889/13,889 (12.2%), browser-zoom 1,188/1,188 (14.5%), select-text 720/720 (5.8%), sticky-header 1,588/1,588 (15.0%), window-drag 240/240 (2.1%), toasts 928/928 (7.0%), tooltip 480/480 (3.8%), type-email 117/117 (1.7%), type-key 118/118 (1.6%); Finds of 3-9 s | all pass: 14.3%, 12.0%, 14.3%, 5.8%, 16.0%, 2.1%, 6.9%, 3.9%, 1.7%, 1.6%; Finds of 3-11 s |
| A16's four new cases | all pass: key-then-enter 116/116 (2.9%), paste-after-label 330/330 (2.4%), long-key-after-label 330/330 (2.1%), toast-push 922/922 (10.3%); Finds of 3-6 s | not in the file |
| A16 at 150% | 44,100/44,100, 13.0%, 96 units, Find 169 s | 44,100/44,100, 13.6%, 96 units, Find 248 s |
| A16 at 200% | 44,100/44,100, 7.5%, 144 units, Find 279 s | 44,100/44,100, 7.5%, 144 units, Find 337 s |
| A16 held-out seed 9000 | 44,460/44,460, 16.1%, 24 units, Find 70 s | 44,460/44,460, 16.1%, 24 units, Find 128 s |

**Find's times at the base and the head on this machine.** Single runs at different times do not compare:
the head's whole run above took 279 s on the 200% set (the run began at 06:09), and the same head took
339-368 s on it between 08:09 and 09:41. So 0fb0616 was built in a throwaway worktree with its own host helper
from its own source, and the two ran back to back, each alone, with a sampler showing only the helper and its
ffmpeg busy during each Find ("Find took", then the scan's own time):

| Run | 0fb0616 | ee5daa4 |
|---|---|---|
| A1 (60 s), three runs each, alternating | 25 s (22.83 s), 24 s (22.59 s), 26 s (24.34 s); median 25 s | 23 s (21.32 s), 22 s (20.65 s), 24 s (22.17 s); median 23 s |
| The 200% set (144 s, 144 units), three pairs | 323 s, 339 s and 350 s; median 339 s | 339 s, 360 s and 368 s; median 360 s |

- A1: the head is about 2 s faster in every pair, Find taking 0.37-0.40 of the recording's length, under
  §5.11's band of 27-33 s converted to this machine.
- The 200% set: the head is 16, 21 and 18 s slower in its pairs (5.0-6.2%), whichever ran first, while the
  base alone went from 323 s at 08:04 to 339 s at 08:24 and 350 s at 09:41. A pair traced through the protocol
  puts the difference in the follow phase (202.4 s against 184.7 s): at two page cuts of one forward session,
  items lost at the cut search the next page in 26-27 calls against 2. That is [15]'s complete template search
  (fc33525, a candidate every 16 video px over the whole region instead of a grid grown coarser to keep at
  most 1,200 candidates); ba8670e makes each candidate cheaper and the backward matches 3.6 times cheaper
  here, but at 200% each part holds four times the pixels. §5.8 records the complete search's price on this
  set as 452 s against 337 s with the incomplete grid; back to back it is now 5-6%. The evaluation sets'
  plans run over their budgets as §5.4 point 7 allows, so §5.11's band does not bound them, and nothing was
  changed: evidence of absence rests on the search being complete.

**Every other end-to-end file**: the 76 files, each alone on the head's build, 4,342 s in all with
`audio-pack`'s retry (4,305 s at 0fb0616 with `native`'s retry; 4,224 s for the head's first runs alone). **75
passed on the first run**, 333 of their 334 cases, as at 0fb0616 (where `native.e2e.cjs`'s
wine case failed once). Here `audio-pack.e2e.cjs`'s crash-recovery microphone case failed once, while the
base's cargo build loaded the machine (9 sound bursts in the stem against 8 in the mixed sound, the mixed
track missing its last 0.5 s chunk at the crash); it passed on the immediate retry (10 of 10) and again
alone on a quiet machine. The recording code is not part of this wave and was not changed by it, so this
does not count as a real failure. The wine case passed first time. The longest files were
`editing-polish` 227 s, `output-formats` 201 s, `export` 190 s, `offline-captions` 156 s and
`camera-director` 152 s, and the same three parts skip for want of what they need (`packaging`'s
`verify-dist` part, `editing-polish`'s E1 and E13).

**The main branch.** The owner's third decision (*The owner's decisions of 2 December 2026*) says "then a full
test pass, then update the main branch ccr-b6df7cf7-yked87. The rarer leftovers are listed as known limits."
Under it, the main branch `ccr-b6df7cf7-yked87` is fast-forwarded to the head that carries this report once
its documentation has been checked.

**After the head: the mirror.** On 3 December the owner made Qbexel's mirror of the text reader (*What
needs a person*), and one commit pointed `READER_MIRROR` at it, changing tests 40, 76 and 87 and the
release check's message with it. That commit was checked on its own: both typechecks and `i18n:check`
pass, and the full vitest run (`--maxWorkers=2`, private `TMPDIR`) passes, 670 files, 8,912 passed and 8
skipped, as at ee5daa4. A run before the review's fixes to the change failed two tests that then passed
alone: test 104's 50 ms bound (99.1 ms for one pattern while the machine was loaded; four runs in a row
alone) and the Electron `Intl.DurationFormat` test of `uiLanguage.test.ts` (the first Electron launch
after a restart timed out). Flown's own `downloadPinned`, with `readerUrls`, `allowDownloadUrl` and Node's
`fetch` standing in for Electron's `net`, fetched the five files from the mirror twice, each time first
from the mirror and never from PaddlePaddle, every size and SHA-256 equal to its pin; the second time the
model files came through `us.aws.cdn.hf.co` and the `inference.yml` files through a path on
`huggingface.co` itself. The end-to-end files, the native builds, both corpora and the English guard did
not run again: none of them reads `READER_MIRROR` (A9's download comes from a local mirror through
`SSW_READER_BASE_URL`, which replaces `readerUrls`), and no text on screen changes.


## Sizes

| What | Size | Against |
|---|---|---|
| `ssw-ocr.exe` (MinGW, mixed profile, `build-native --require` here) | 16,323,072 B installed, 4,084,828 B at brotli 11 at integration; 16,323,584 B and 4,086,548 B after round 6 and at the final verification (0fb0616); 16,328,192 B and 4,088,606 B at the head (ee5daa4), with [15]'s complete search | `OCR_BUDGET` 17.2e6 / 4.3e6 (P2 set it about 5% over the measured size; §16.2 now says so), under decision 1's 5 MB line; its imports are exactly `OCR_IMPORTS` |
| The other helpers, rebuilt | `ssw-capture.exe` 453,120 B; `ssw-speech.exe` 3,611,136 B; `ssw-speech-compat.exe` 3,478,528 B; `ssw-llm.exe` 7,320,576 B; the same at the head | `ssw-llm.exe` within `LLM_BUDGET`'s installed size (build-native checks it); `ssw-capture.exe` has no budget, and the speech helpers count toward `SPEECH_BUDGET`, which only `verify-dist` checks (not run here: no Windows installer is built) |
| Host `ssw-ocr` (Linux, the e2e runs only, not shipped) | 17,361,384 B at integration; 17,358,560 B at the final verification; 17,364,008 B at the head | |
| `out/main` | 6,494,296 B at integration (+538,239 against the build of 37f9355); 6,516,041 B at the final verification (+559,984, `fix/bleep-speed` included); 6,559,323 B at the head (+603,266; +43,282 against 0fb0616) | the scan, the rules worker, the vendored libphonenumber-js and double-metaphone (432,283 B of source) |
| `out/renderer` | 35,079,669 B (+448,575); 35,087,534 B (+456,440) at the final verification; 35,105,031 B (+473,937; +17,497 against 0fb0616) at the head | |
| `out/preload` | 28,730 B (+2,680), the same at the final verification; 28,855 B (+2,805; +125 against 0fb0616) at the head | |
| The reader's models, downloaded on request | 27,608,757 B, the same at the head | five files, pinned by size and SHA-256 |
| `resources/THIRD_PARTY_NOTICES.txt` | 753,403 B, the same at the head | `npm run notices -- --check`: up to date |

The integration figures of `out/main`, `out/renderer`, `out/preload` and the host `ssw-ocr`, the vendored
source's 432,283 B and 37f9355's sizes behind the differences come from the integration step's own output in
its transcript: no saved log holds them. The per-file sizes in its three saved build logs (written at 01:33,
02:21 and 03:08 UTC on 24 November) agree with them to rounding for `out/renderer` and `out/preload`, but not
for `out/main`: there they sum to 6,493,560 B, 6,493,900 B and 6,494,520 B, 224 B or more from 6,494,296 B,
where rounding allows 70 B (14 files, each printed to the nearest 10 B). The build it measured ran at 02:40
and printed to no file, so it left no log.


## What is left

Integration's list, item by item, as it stands at ee5daa4 and still at the head (the mirror commit changes
none of it; checked against the code, the rounds' reports, the final verification's runs in *Tests* and the
head's in *The verification of the head*):

1. **Find blacked out recordings that change page or zoom.** Done (rounds 1 and 5). Every A16 case and
   the evaluation sets at 150%, 200% and the held-out seed cover every item-frame, with 1.6-16.1% of a
   frame covered on average against the blackout check's 25%, at the final verification and at the head
   (where A16 has fourteen cases). Two smaller over-coverings remain, both within the checks and neither
   showing anything: each page cut of the evaluation sets is covered whole for about 0.33 s until that
   page's read (the lost areas at a cut, §5.8), and on the held-out set one email lost at a cut keeps a
   whole-frame cover for one 6 s page (4.3 points of its 16.1% as the fifth round measured it at a8dbddd, a
   figure from that round's own report that no saved log holds; the set's share is 16.1% at the final
   verification and at the head too).
2. **Covers started a frame or two late on some scroll-ins.** Done (round 2): A1, A18 and A20 cover
   every planted item in every frame, at the head too (A18 in its *Wait for Find* run). A1's and A20's exports
   compare identical over the two recordings, and A18's export shows a drawn cover's colour in each cover's
   box, checked pixel by pixel every 30th frame (7450c6a); its *Stop Find and export* run had 0 covers at the
   final verification and at the head (line 28 of each `ab-whole.log`), so its export check judged nothing
   there.
3. **Find was about ten times slower than its budget.** Done for this machine (round 6): A1's Find took
   27-28 s for its 60 s recording (27 s in the final verification's whole run), within §5.11's band of
   27-33 s converted to this machine. At the head it takes 20 s in the whole run, and 22-24 s against
   0fb0616's 24-26 s when the two run back to back, about 2 s faster in every pair and under the band.
   The evaluation sets' plans (24-144 units) run over their budgets as §5.4 point 7 allows, so their
   Finds (125-358 s for 144 s after round 6; 128, 248 and 337 s at the final verification; 70, 169 and
   279 s in the head's whole run) are not bounded by the band. Single runs at different times do not
   compare: back to back, the head's Find of the 200% set is 16-21 s (5.0-6.2%) slower than 0fb0616's,
   the price of [15]'s complete template search (§5.8; *The verification of the head*). The reference
   PC's measurements are decision 8's (below).
4. **A16's other cases.** Done (rounds 2, 3 and 5): all ten tracking cases pass, and at the head the
   four the review's fixes added too (`key-then-enter`, `paste-after-label`, `long-key-after-label`,
   `toast-push`).
5. **A7, A13 and A21.** Done (rounds 1 and 4). They pass at the head, A7 now also checking *Copy
   chapters* and the output file names ([1]).
6. **The scan swallowed a walk's error.** Done (round 3): the log names the error's kind and Find's
   result says how many items were not followed.
7. **Left from the parts' reports.** Done (rounds 3, 4 and 7): Everywhere's estimate line;
   Everywhere's places as suggestions; the Covers row and Cover section placed as §2.2-2.3 say; the
   duplicated helpers in `helperUse.ts`; the pack's share and description sidecar masked; the copies
   offer writing the project first; Find's result line in the Private info section. That last change
   put two live result lines in the page while Review covers the section (A10 met two elements, and a
   screen reader heard each step twice): the lines now show in one place at a time (d2ae212), and the
   copies offer goes with the section's line as §2.12 asks (e865ee5). Two points of the parts' texts
   the build does not do, now written into the design as built: Private info at the top of the Shapes
   tab (the English guard refuses the move; §2.1), and see item 8.
8. **The design's text against the build.** Done in round 7, each with its measurement or reason in
   the design and in its commit: §5.5's tiles (as few as cover an area, spread evenly, not a 64 px
   overlap) and §13.3/§16.2's size and `OCR_BUDGET` (29b580a); §5.8's follow session span `[from, to]`
   (f19f4a1); §6.1's padding at line ends and §6.10's continuation gap (b9d04ea: the design's numbers
   touched visible items past tests 102 and 103's limits); §7.2's one-word secrets said aloud and
   §6.15's false-hit corpora, with tests 133 and 134 leaving this design out of the docs they read
   (e961d1a); §2.1's placement (3bc15ac); §17.3's lossy-route threshold (69f6d65, see *Tests*). The one
   difference that touched a decision of §0, the phone region of an English UI, was fixed in the
   review's work (below).
9. **Not run here.** The Rust tests and `npm run test:native` have run since (round 6, the final
   verification and the head: R1-R32 pass but R8 and R10, which need Windows; the crate's unit tests, 21
   at the final verification and 26 at the head; test:native 13 of 13). Still not run, and not runnable
   here: `verify-dist` (no Windows installer is built here: electron-builder's Windows Electron is not
   cached and nothing is downloaded) and axe-core (not installed, and installing is not allowed here; A11
   audits names, references, ids, dialogs and menus itself).

Found since, and where each stands at the head:

- **Phones of an English UI.** Done in the review's work, not a finding of its own. An English UI used
  the United States' phone region whatever the PC's format locale, against §2.5 and §0 decision 2; the
  PC's region now comes from the system locale (Windows' format locale) whatever the UI's language
  (7fe297d), read past a POSIX code set or modifier such as `en-US@posix` or `en_GB.UTF-8` (34289ba),
  with tests in `autoBlurFind`. The end-to-end Finds still add GB and BD in the dialog (e38d3df): this
  test machine's region is the United States, and the evaluation set's truth counts British and
  Bangladeshi numbers. §17.3 A16 says so since 09b6dbc (it had called the United States the region an English
  UI has).
- **Test 133 is one hit below its limit**, at the head too. Flown's docs read as speech give 9 hits in
  456,506 words at the head (456,553 with 90fd2b2's changes to the features list and release notes), one fewer
  than the 10 it allows (two are the sample address `anna.li@acme.de` in
  `docs/design/publish-pack.md`, found by the one-word rule). Two more hits fail it, as a doc adding two
  sample emails or card numbers said in prose would; nothing is wrong with the rules.
- **Cover this text everywhere's estimate.** Done by the review's [27] (ab84d48, 782502b): the dialog
  shows Find's estimate only when the run will read the video, not when it follows the reads main kept.
- **Output file names.** Done by the review's [1] and [9] (9787455, 3c979a5, 8473d3a): the name the save
  dialog offers, the batch's file names, the chapter parts' names, the guide's file name and the name
  Export captions offers come from the private view (tests in `autoBlurOutputNames` and `captionsPanel`),
  and A7 checks the parts' names and the name the save dialog offers.
- **The helper's `second`** counts a match a few pixels along the best match's own line, so on scrolls
  at an odd speed a true match is not clear and the walk is lost every other frame, which grows lost
  areas (round 2's finding). Still so at the head: `second` (`native/ocr/src/follow.rs`) leaves out only
  the matches within 2 px of the best, which [15]'s changes kept. Leaving the best match's own line out
  of `second` needs a Rust test and a rebuild of the Windows helper.
- **In-place reads are never thinned** (round 3), at the head too: recordings full of one-line
  corrections spend more units. The item's second half (a typed key kept in a terminal line whose label
  starts more than 64 px to its left, read through a settle area that cut the label) was settled by the
  review's [7] (8334450, 1e0fab2, 90fde13): a burst on one line three tile columns wide or more reaches up
  to 480 px times the display scale to its left in its settle and typing reads.
- **Flakes outside this wave.** At the final verification `native.e2e.cjs` failed once in its case for
  the real `ssw-capture.exe` under wine (exit code 0 where 3 is expected, with the expected message) and
  passed whole on its retry alone; at the head it passed first time. At the head `audio-pack.e2e.cjs`'s
  crash-recovery microphone case failed once while another build loaded the machine, and passed on its
  retry and again alone. The capture helper and the recording code are unchanged since 37f9355.
- **Confirmed by the lead on 3 December 2026**, as the rounds asked, each against its diff:
  - 0f14105 changes test data, not a check: the tracking set now writes "Password" in the row above each
    planted password and gives the dragged window that label row, as §6.7 finds a password by its label and
    decision 2 leaves an unlabelled random-looking string off. With the product unchanged, this turned A16's
    select-text and window-drag cases, which missed only that password (600 of 720 and 168 of 240 item-frames
    covered, as its message says), into passing ones; every planted item is still planted and must be covered
    in every frame, and no threshold changed. It also keys the end-to-end file's cache of the rendered set by
    the generator and the helpers it plants with, and adds a test (`autoBlurTrackFixtures`) that fails if the
    default rules miss an on-by-default planted item.
  - e38d3df changes settings, not a check: every case that runs Find through `runFind` now ticks Great Britain
    and Bangladesh in Find's dialog (A1, A7, A10, A16 and A20; its message names A1, A16 and A20), as §2.5 and
    §6.8 let a user add regions there and as the evaluation set's truth was scored with the United States,
    Great Britain and Bangladesh. The regions can only add hits: with them A1 finds crm-1's
    01712-345680, which it had missed on 198 item-frames (its message). No check or threshold changed.
  - 7450c6a changes how A18's export is measured, every 30th frame and within 24 levels as before: instead of
    each cover's box, 3 px in from its edges, spanning at most 24 levels, each pixel there must be within
    24 levels of the colour of a cover drawn over it. That is stricter where a box shows one colour that is no
    cover's, and looser in three ways: a pixel may show any overlapping cover's colour, pixels within 3 px of
    another cover's edge are not judged, and 24 levels either side of a colour allow a range of 48 where the
    spread allowed 24. The old check failed a correct export, two overlapping covers' colours in one box; on
    the recording with nothing drawn the new one finds all 92 boxes the old one finds (its message). §17.3 A18
    was given this method in the same commit: the threshold's number is unchanged, not its meaning. On the
    *Stop Find and export* run, with 0 covers, it judges nothing.
  - e9ff05c measures each of a wrapped item's own rectangles instead of their bounding box, which took in
    other words' ink (a log line's time before a JWT), so that no cover of the item alone could pass; §17.3
    A16 asks for the item's whole ink inside a cover, every rectangle is still checked in every frame and the
    rule is unchanged. Its message's count is close, not exact: at e9ff05c `truth.json.gz` has 6 wrapped
    items, 5 of them on by default, and `holdout-truth.json.gz` 7, 6 of them on by default.
- **The rebuilt rules' known limits and leaks.** Every problem the final check left open, and the prices
  of the last two rounds, are under *Known limits* with their numbers at the head; by the owner's third
  decision they ship as known limits. What the corpora still leak is under *Known leaks*: the stack
  857,171 of 11,086,549 toast frames, the speech rule 792 of 9,206 vectors, 553 of them under no stated
  limit (412 of those a code split by a break beside a four-digit number). Two limits no test holds, both
  stated in §7.2 since 09b6dbc: an address whose domain is written as one word gives no hit when said as the
  transcript's first words ("jsmith at gmail.com is my email" opening a recording) or after Bangla, Hindi or
  Spanish words, as the stop words are English only.
- **Commit messages that cannot be amended.** cd1e9a1 says it added no notice on recordings without toasts,
  and 9881889 that the fourth round's assertion passed under the regression check's mutant: neither is so.
  cd1e9a1, 6651259 and 0e6be87 count the pop-up probe over all three of its files and §6.13 over two, and
  1684e29's message calls the first count wrong, though both hold for what they count (*The regression check
  and the fifth fix round*).

## What needs a person

**The Hugging Face mirror** (decision 10, a release blocker until then), the first item here until 3
December 2026, is made. The owner created Qbexel's model repository, `qbexel/flown-text-reader` on Hugging
Face (nothing was uploaded from here), with these five files byte for byte at these paths, PaddleOCR's
Apache-2.0 licence text and a NOTICE. At its commit `3dd2ed9af34bc2679f41252ad22cbe59d0be4cea` each file,
downloaded through the address the app uses, matched its size and SHA-256. `READER_MIRROR` in
`src/shared/privacy/readerCatalog.ts` names that repository and commit, so the reader downloads from it
first and from PaddlePaddle's pinned commits second, and `verify-dist` no longer stops a `FLOWN_RELEASE=1`
build for it. 27,608,757 bytes in all:

| File (path in the mirror) | Bytes | SHA-256 | Upstream, pinned commit |
|---|---|---|---|
| `PP-OCRv6_tiny_det_onnx/inference.onnx` | 1,780,590 | `193bab7a04fca699a6c82e6abb5b81bdb28177f0abd4062552b04908dafb19f8` | `PaddlePaddle/PP-OCRv6_tiny_det_onnx` at `2ba1506c0380` |
| `PP-OCRv6_tiny_rec_onnx/inference.onnx` | 4,462,639 | `9ef676d6ed3c88256a2d92c640c44f25b0c40947e111b14b8be8f594091563e6` | `PaddlePaddle/PP-OCRv6_tiny_rec_onnx` at `2612ab37152a` |
| `PP-OCRv6_tiny_rec_onnx/inference.yml` | 55,571 | `66170210bad538e83fff3c4a3867e547d6bf20b50d64b20347c4b913f3034ea1` | `PaddlePaddle/PP-OCRv6_tiny_rec_onnx` at `2612ab37152a` |
| `PP-OCRv6_small_rec_onnx/inference.onnx` | 21,159,378 | `5435fd747c9e0efe15a96d0b378d5bd157e9492ed8fd80edf08f30d02fa24634` | `PaddlePaddle/PP-OCRv6_small_rec_onnx` at `b8f84f0b80c5` |
| `PP-OCRv6_small_rec_onnx/inference.yml` | 150,579 | `ab078671bb49f06228eadccd34f1bb501e157f7a047095ffb943ba81512c77d1` | `PaddlePaddle/PP-OCRv6_small_rec_onnx` at `b8f84f0b80c5` |

1. **§0 decision 8's checks on the reference Windows PC**: R8 (killing the helper kills its ffmpeg) and
   R10 (the Windows reader, `WINDOWS_READER_ALLOWED` stays false until it passes: 95% or more pattern
   recall and 99% or more padded coverage) with `cargo test` on Windows; the helper's speed, memory and
   size at 1080p, 4K and 7680×2160 (§5.11), including Find's wall time (on this machine, at the head,
   A1's Find is under its band and the 200% set's 5-6% slower than 0fb0616's); the 30 real recordings
   (97% or more covered, nothing found ever shown) with their units distribution; pop-up false hits at
   most one per 10 minutes, which the stack corpus' made recordings put higher for several kinds: two that
   rose with the rounds, picture-in-picture video whose motion reaches its window's right edge (K12, which the
   owner accepted: about 63 notices over no toast every 10 minutes of the video) and a pop-up kept open in the
   corner while the page scrolls (about 1.9), and, at 0fb0616 and every version measured since, a chat widget
   or a tray flyout opening and closing over a page scrolling every 3-9 s (about 5.3), a picture-in-picture
   window closing in the corner (about 1.6), pop-ups the user opens on busy pages (about 1.3) and taskbar
   icons flickering under the toasts' column (14 in each one-minute recording), among others (*Known limits*);
   where Windows with a right-to-left display language shows its toasts (none is found at the bottom
   left); and that the WER registry value and the run-time flags leave no crash report.
2. **The native Bangla review** (§12.4): the spoken word lists, the Bangla label tables of
   `src/shared/privacy/detect/tables.ts` and the `privacy` catalogue's Bangla messages, through
   `docs/design/output-and-languages.md` §15. No translation was written here. Since 0fb0616 the speech
   rules also read মানে as a filler inside a number, and মানে, উম, আর and ড্যাশ as fillers between a code's
   word (or a CVV's) and its value; ছিল and হবে, with হলো, হল and হচ্ছে, after a
   password's word and now also between a code's word and its value; নম্বর and নাম্বার between a code's
   word and its value ("আমার পিন নম্বর হলো ৪৮ ২৯"); ড্যাশ between an address's parts, typed `-`; and
   কম, নেট and অর্গ, an address's ending said in Bangla, typed com, net and org. The Hindi and Spanish
   words added with them (उम; था, थी, होगा and होगी; नंबर; English digits written in Devanagari, ज़ीरो to
   नाइन; era, fue, ser, será and número; guion and guión between an address's parts, typed `-`; and the
   Spanish words of `SAID_CODE_PHRASE` and `SAID_BEFORE_VALUE`) have no native review planned: §12.4 names
   Bangla only. The stop words a name must follow before a domain written as one word (`SAID_ADDRESS_STOP`)
   are English only, so such an address said after Bangla words ("আমার ইমেইল jsmith অ্যাট gmail.com") gives no
   hit; §7.2 states it since 09b6dbc.
3. **The other account's optional `private.json`** (decision 9, §18): ask for it; this wave works
   without it and reads nothing of it.

