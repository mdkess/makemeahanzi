# Stroke Grader and Practice Page — Design

Date: 2026-12-14
Status: draft for review

## Intent

Martin is learning to write Chinese and wants to get genuinely good at it. He
plans to rebuild a writing-practice app (he once built FluentCard.com) on top
of a revived fork of Make Me a Hanzi (`mdkess/makemeahanzi`). The work is
split into three projects, in this order:

1. **Grader + practice page** (this document): a stroke grader and a bare
   single-character writing page to get the *feel* of practice right.
2. **Dataset cleanup**: clean medians, real-vs-fake hooks, stroke types,
   stroke relationships, validation by sampling. Its requirements will be
   informed by what the grader turns out to need.
3. **The app**: the real practice product. Later.

This project exists to answer one question by hands-on use: *what does
practice that actually makes you better feel like?* The grader is built for
real (not a throwaway), but the page around it is a test bench, not a
product. "If we decide to throw it out, we can throw it out."

### Why existing approaches fall short

- **Hanzi Writer's matcher** (`chanind/hanzi-writer`, `src/strokeMatches.ts`)
  is a pass/fail gate per stroke with loose fixed thresholds: average
  distance to the median, start/end within 250/1024 units, average direction
  not reversed, Fréchet shape distance ≤ 0.4 after normalization (±11°
  rotation), length ≥ 35%. It also checks for a better-matching later stroke
  and for backwards strokes. It is designed to be forgiving for beginners,
  judges strokes against the template's fixed position, and says only yes or
  no.
- **Dynamic time warping**: Martin tried DTW in the past and remembers the
  results as not great. Fréchet distance is a close relative. Neither should
  be assumed to be the answer; shape comparison must be chosen by measuring
  against the test set below.
- Per-stroke matching alone cannot catch the mistakes Martin cares most
  about: **how strokes sit relative to each other**. Example: in 扌 the
  vertical must cross the top horizontal and rise above it. Drawn with the
  horizontal at the very top, it reads as 干 and must fail, even if every
  stroke individually resembles its reference.

## Goals

- A grader that judges a learner's strokes against a reference character and
  produces **specific, graded feedback**, not just pass/fail:
  direction, start/end placement, shape, length/proportion, missing end hook,
  and relationships between strokes (crossing, touching, which stroke sticks
  out past which).
- All judgement is **relative to the learner's own writing**: after the first
  stroke or two, the grader infers where and how large the learner is writing
  the character, and judges later strokes in that frame. Writing small or
  off-centre is not by itself a stroke error; it is reported separately as a
  hint.
- **Forgiving and strict in the right places**: tolerant of natural hand
  wobble, speed and small proportion differences; strict about direction,
  stroke order, missing hooks, wrong stroke, and broken relationships.
- A local practice page to feel this out, with two modes (Guided and Free),
  a strictness dial, and character selection (type one in, or random).
- A repeatable, automated test bench so Claude can test and tune the grader
  without a human drawing, plus browser-level tests that draw on the real
  page.

## Non-goals (this project)

- Fixing the dataset itself (beyond the load-time start-hook trim below).
- The real app: accounts, spaced repetition, progress tracking, the
  automatic Trace → Guided → Free ladder, visual polish.
- Long-form / multi-character writing (wanted later; don't preclude it).
- Traditional characters (they may load and work, but nobody checks them).
- Native haptics.

## Anti-goals (failure even if it "works")

- Passing a character whose stroke relationships are wrong (the 扌/干 case).
- Rejecting natural, legible handwriting because it doesn't trace the font.
- Vague feedback ("wrong") when a specific reason is knowable ("missed the
  hook", "start higher", "this stroke should cross the horizontal").
- Hints and judgements anchored to the template's fixed position rather than
  to where the learner is actually writing.
- A grader whose quality can only be judged by Martin drawing by hand.

## The practice page (test bench)

A single local web page. Controls are plain toggles; how it looks is
deliberately unimportant ("we can figure out how we make it nice later").

**Choosing a character**: a text box to type a character, and a "Random"
button that picks a common simplified character (see Data).

**Writing surface**: a square area that accepts mouse, trackpad, touch and
stylus. It must work on a phone or iPad on the same network as well as on a
desktop browser, so the surface must suppress scrolling/zooming while
writing.

**Controls**:
- Mode toggle: **Guided** / **Free**.
- **Strictness** dial: one control that moves the thresholds for
  good / close / wrong and how quickly automatic hints appear.
- **Show outline** toggle: faint reference outline behind the writing
  surface (tracing). Off by default.
- **Hint** button (Guided mode): flash the expected stroke.
- **Retry** / **Next** buttons.
- **Debug panel** toggle: shows every check's raw score and threshold for
  the last stroke (or whole character), and the inferred frame. This is the
  main tool for tuning the feel.
- **Save attempt**: exports the strokes just drawn (raw points with
  timestamps, the character, the mode) as a JSON file, so Martin's real
  writing can become test fixtures.
- **Flag this character**: records the character with a short note when the
  reference data itself looks wrong (see Decisions).

### Guided mode (stroke by stroke)

When the pen lifts, the stroke is judged against the next expected stroke
(and, as Hanzi Writer does, against later strokes to catch "you drew the
wrong stroke"). Three outcomes:

- **Good**: the learner's ink stays exactly as drawn (no snapping to a
  perfect stroke). Light haptic tick where supported.
- **Close**: ink stays; a short note appears near the stroke giving the single
  most useful correction ("a bit high", "too short", "start further left").
  Softer haptic. Proceed to the next stroke.
- **Wrong**: ink fades out; firmer double haptic; one specific hint ("wrong
  direction", "missed the hook", "should cross the horizontal"). The learner
  redraws the stroke.

**Hint flash**: tapping Hint, or failing the same stroke twice, flashes the
**single expected stroke** (not the whole character), animated in its writing
direction, **positioned in the learner's frame**: where it belongs relative
to the strokes they have already drawn, at their scale. Before any frame
exists (first stroke), it is shown in the writing box's default position.

**End of character**: show the learner's character with the reference
faintly overlaid, scaled and positioned to match the learner's frame, plus
the one or two most important notes. Size/position notes ("you're writing
small", "drifting left") appear here, not on individual strokes.

### Free mode (write the whole thing, then grade)

The learner writes the whole character with no interruptions, then presses
**Done**. The grader then:

1. Works out which learner stroke corresponds to which reference stroke
   (an assignment problem; the old `tool` branch has a Hungarian-algorithm
   implementation in `lib/hungarian.js` as precedent), allowing for strokes
   written out of order, reversed, missing or extra.
2. Infers the learner's frame from the matched strokes as a whole.
3. Grades each stroke and each relationship in that frame.

**Results**: each stroke tinted good / close / wrong, with a note pinned to
each mistake; stroke-order mistakes called out ("strokes 3 and 4 are in the
wrong order"); a replay of the learner's stroke order beside the correct
order; the reference overlay in the learner's frame; size/position notes.
**Retry** clears the surface.

### Haptics

Nice-to-have. Use the browser vibration API where it exists (Android). On
iPhone/iPad it is essentially unavailable from a web page; that is accepted
for this project. Native haptics belong to the real app.

## The grader

A self-contained library with **no dependency on the page or the browser
DOM**, so it can move into the real app and run headless in tests.

### Inputs and outputs

- Input: the reference character (stroke outlines and medians from
  `graphics.txt`, after the load-time fix below), the learner's strokes so
  far (each a list of points with timestamps), the mode, and the strictness
  setting.
- Output per judged stroke: outcome (good / close / wrong), the score for
  each individual check, the single most important feedback message (if
  any) with where to anchor it, and whether the learner's stroke matched a
  different reference stroke better.
- Output per character: per-stroke results, relationship results,
  stroke-order findings (Free mode), the inferred frame, and size/position
  notes.

### The learner's frame

The grader maintains a transform from reference coordinates to the
learner's writing (at least uniform scale plus translation). It is
estimated from the strokes judged so far, updated as strokes are added, and
used for all position checks and for placing hints and overlays. With no
strokes yet, the default frame maps the reference box onto the writing
surface. How many strokes are needed before the inferred frame is trusted,
and whether to allow slight rotation, is for the builder to determine
empirically from the test bench.

### Checks

Each check produces a score and, when off, a specific message. Which
checks exist is decided here; how each is computed and thresholded is left
to the builder, to be chosen by measurement on the test bench.

| Check | Catches | Example message |
|---|---|---|
| Direction | Stroke drawn backwards | "Wrong direction: start at the top" |
| Start / end placement (in learner's frame) | Stroke starts/ends in the wrong place | "Start a bit higher" |
| Shape | Wrong stroke shape (e.g. straight where it should bend) | "This stroke should turn right at the bottom" |
| Length / proportion (relative to the learner's other strokes) | Too short / too long | "Too short" |
| End hook | Missing (or spurious) hook on hooked strokes (竖钩, 弯钩, 戈's hook, …) | "Missed the hook" |
| Relationships | Crossing / touching / protrusion between pairs of strokes wrong | "The vertical should rise above this horizontal" |
| Wrong stroke | Learner drew a different stroke of the character | "That's stroke 5; this one comes first" |
| Order (Free mode) | Strokes written out of order | "Strokes 3 and 4 are in the wrong order" |
| Size / position (character level) | Writing small, large, or drifting | "You're writing small" |

**Relationships** are derived automatically from the reference medians, not
hand-authored: for each pair of strokes that cross or touch in the
reference, record that they do and roughly where along each stroke (for 扌:
the vertical meets the top horizontal partway down its length, not at its
top end). The learner's corresponding strokes are checked for the same
relationship within tolerance. Stroke pairs that don't interact in the
reference only need their relative placement checked loosely.

How strict each kind of relationship is (decided with Martin):

- **Crossings and protrusion are strict.** A crossing that is missing,
  added, or moved (e.g. to a stroke's end, turning 扌 into 干), or a
  stroke that fails to stick out past another where it should, makes the
  stroke **wrong**.
- **Touches are forgiving.** The source is a brush font, so many strokes
  touch (corners of 口, stroke ends meeting neighbours) where ordinary
  handwriting leaves a small gap. A small gap where the reference touches
  is at most **close**, never wrong.
- **Touch is judged on inked width, not centrelines.** The learner's
  strokes are drawn with visible width; two strokes count as touching when
  their inked widths meet, even if the thin lines through their middles
  don't.

**End hooks** are detected from the reference median (a short final
segment turning sharply). The learner's stroke is checked for a matching
final turn.

### Strictness

One dial maps to the set of thresholds for good / close / wrong and to how
soon automatic hints appear. The default setting should feel like a fair
teacher: clean legible handwriting passes, the mistakes in the anti-goals
list fail.

## Data

- **Source**: `graphics.txt` in this repository (9,574 characters, stroke
  outlines plus medians; 1024-unit box with an inverted y-axis, documented
  in the README).
- **Load-time start-hook trim**: about a quarter of all strokes in the
  current data begin with a fake "hook" where the median starts in the
  font's brush-entry bulge and then turns (visible on 人, 何, 什, 忽, 苑, and
  both verticals of 打). This would wrongly penalise where the learner
  starts. Until the dataset project fixes the data, the grader's data
  loader trims leading median points that bend sharply away from the
  stroke's main direction. A crude version (drop leading points whose first
  segment deviates more than 30° from the direction to the point ~30% along
  the stroke, while that first segment is short) already straightens 打's
  verticals in a quick test. The real **end** hooks must survive this trim.
- **Random character pool**: common simplified characters. A suitable
  permissively-licensed source is Unicode's Unihan database, whose `kTGH`
  field marks characters in the 2013 Table of General Standard Chinese
  Characters (通用规范汉字表) with their index; the first 3,500 are the
  most common level. Limit the pool to those present in `graphics.txt`.
- **Licensing**: `graphics.txt` is under the Arphic Public License (see
  `COPYING`). The page is local, so nothing new is distributed; keep the
  license files intact.

## Testing

The grader must be testable without a human. Three layers:

1. **Synthetic handwriting test set.** Generated from reference medians:
   - *Should pass*: correct strokes with realistic variation (smooth wobble,
     uneven point spacing and speed, small over/undershoot at the ends,
     uniform scale and offset of the whole character, slight rotation,
     modest proportion changes).
   - *Should fail, with the right message*: reversed strokes; skipped end
     hooks; added hooks; strokes that start/end in the wrong place in the
     learner's frame; the 扌→干 relationship break and similar ones
     (crossing moved to a stroke's end, a crossing removed or added);
     wrong stroke drawn; strokes too short; strokes swapped in
     order; missing and extra strokes (Free mode).
   - *Should be "close", not wrong*: a small gap where the reference
     strokes touch.
   - Run across a fixed, sizeable sample of common characters, reporting
     pass/fail rates per category, so threshold changes are measurable.
2. **Recorded real attempts.** JSON files saved via "Save attempt", labelled
   by Martin with the expected outcome, kept in the repository as fixtures.
   They anchor the synthetic set to real handwriting. **Checkpoint**: once
   the page and Save attempt work, and before the default thresholds are
   finalised, Martin writes and labels a couple of dozen characters
   (some deliberately wrong). Tuning the "fair teacher" default uses these,
   because synthetic strokes from the font can't show how real handwriting
   differs from a brush font (slant, hook size, proportions). The labelling
   format is left to the builder; it must at least capture the expected
   outcome per stroke and per character.
3. **Browser tests** that draw on the real page by simulated pointer input
   and assert the visible outcome (ink kept/faded, message shown, hint
   placed in the learner's frame), in both modes.

Success for this project: Martin practises on the page and says the feel
is right (or tells us precisely what isn't), and the automated test set
shows the anti-goals are caught while varied-but-correct writing passes.

## Decisions made by Claude (Martin to check)

- **Stack**: TypeScript, running in the browser; the grader as a separate
  module with no DOM dependency. Dev server reachable from other devices on
  the local network for phone/iPad testing.
- **Portability hedge**: the real app's platform (web or native) is not
  decided. The grader core is plain TypeScript with no runtime
  dependencies, and its test cases are stored as language-neutral JSON
  (input strokes → expected outcome and message), so a future native port
  can be checked against the same cases.
- **The data's stroke order is the only accepted order for now.** Alternate
  accepted orders are out of scope. To keep bad data from silently
  misleading practice, the page has a **Flag this character** control that
  records the character and a short note to a local list, and flagged
  characters are left out of the Random pool. That list feeds the dataset
  project.
- **Location**: inside this fork (`mdkess/makemeahanzi`) in its own
  top-level directory, leaving the data files at the root untouched.
- **Ink is never snapped**: the learner always sees their own strokes.
- **Free mode is graded on an explicit "Done"**, not automatically when the
  stroke count is reached.
- **Size/position feedback only at the end of a character**, never per
  stroke.
- **Wrong strokes fade; close strokes stay** (Guided mode).
- **Automatic hint after two misses** on the same stroke (tunable via
  strictness).
- **Random pool from Unihan `kTGH`** (common simplified characters).
- **Save attempt** export, to turn real writing into fixtures.

## Left to the builder

- The algorithm and thresholds for each check, including the shape metric
  (to be chosen by measurement, not assumption; DTW and Fréchet are
  candidates, not defaults).
- How the learner's frame is estimated and when it is trusted.
- Wording of feedback messages and how the top message is chosen.
- How the data is loaded or pre-split for the page (`graphics.txt` is
  ~30 MB).
- Page layout and the exact form of each control.
- The synthetic noise models and test-set size.
