# The Reader and the Instructor: Grading in Two Questions — Design

Date: 2026-12-18
Status: draft for review
Builds on: `2026-12-14-grader-practice-design.md` (the grader and practice page, now built)

## Intent

Practice should feel like being nudged towards more beautiful writing, not
like fighting the grader. Martin tightens up his writing over many attempts.
Each attempt should leave him knowing one thing he could do better, and never
leave him blocked by something a reader of Chinese wouldn't even notice.

### What goes wrong today

The grader asks one question, "does this stroke match the font closely
enough?", and every check can block. Two real sessions show the cost:

- **铁, stroke 5 (竖提), six attempts, all marked wrong.** In every attempt
  the vertical was right. The flick rose at 55–65°, where the font's rises at
  about 30°: a style difference, not an error. Separately, the learner's 提
  (stroke 4) ran about 80 units long, and that single error was charged again
  on stroke 5 three times:
  - the crossing position was measured as a fraction of the long 提;
  - the "stick out" tolerance grew with the long stroke;
  - the frame, fitted partly to the learner's high horizontals, made the
    vertical look too long.

  Some of this is now fixed (commit `2b7744df`: shape judged part by part,
  crossings measured from either end), but the structure that produced it
  remains.
- **Errors accumulate.** The learner's frame is fitted to every accepted
  stroke, so one misplaced early stroke tilts the yardstick for every later
  one. After a single short first stroke the frame doesn't move at all, so
  stroke 2 is judged against the font's absolute position. A learner who
  starts a little low is then judged as if every later stroke were misplaced.

Martin's words: if the first stroke is too low, every other stroke will
naturally be lower, and "the tolerance should be relative to the position of
that first stroke rather than relative to the ground truth".

## The two questions

Grading is split into two questions with two different judges.

1. **The reader: would someone who reads Chinese read this as the
   character, and was it written the way the character is written?** This is
   the only thing that can fail an attempt. It has two parts:
   - **Reading:** would the finished ink read as the character? This is
     generous: a character written tiny in the top-left corner, tall and
     narrow, or short and wide still reads, so it passes.
   - **The rules of writing**, decided with Martin:
     - each reference stroke written as one continuous stroke;
     - the right number of strokes;
     - in the right order;
     - each the right way round;
     - with its hook where the stroke has one.

     Writing 口 as anything but three strokes in the right order is wrong,
     even though the ink would read.
2. **The instructor: would a language teacher call this well written?** This
   never fails anything. It nudges, one thing at a time, towards the
   proportion, balance and stroke shapes of good handwriting. Because the
   reader has already matched the learner's strokes to the reference and
   worked out how they were scaled, the instructor measures proportions
   against the learner's own writing, never against the font's absolute
   position.

## Goals

- A **reader** that decides whether the writing reads as the character and
  follows the rules of writing. It ignores everything a reader doesn't care
  about:
  - position on the pad;
  - overall size;
  - separate horizontal and vertical scaling;
  - a little slant.
- An **instructor** that finds what would most improve the character, ranks
  it, and shows the top item, visually where possible. Examples:
  - "make the flick flatter";
  - "the 提 is too long";
  - "钅 is too wide for 失";
  - "the three horizontals are crowded at the top".
- **Guided mode stops a stroke only for real errors**, judged against what
  the learner has actually drawn. Everything else lets them keep writing and
  feeds the instructor's review at the end.
- **A mistake is charged once, to the stroke that made it.** No check may
  become harder because an earlier stroke was off.
- **Free mode becomes a pad.** Write anywhere at any size, press Done, get
  the reader's verdict, then the instructor's review.

## Non-goals (this project)

- **A bar that rises with the learner's skill.** Discussed, and wanted
  eventually, but it needs per-learner history, which is the app's territory.
  The strictness dial stays for now (Claude's call).
- **Recognising characters other than the one being practised.** The reader
  answers "does this read as 铁?", not "which character is this?".
- **Alternative stroke orders, traditional characters, multi-character
  writing.** Unchanged from the first design.
- **Visual polish of the page.**

## Anti-goals (failure even if it "works")

- **Stopping a stroke that a reader would read correctly** because of an
  angle, a proportion or a position.
- **Charging one mistake more than once**, on the stroke that made it and
  again on later strokes.
- **Tolerances that tighten after an early mistake.**
- **Passing a confusable character:**
  - 土 for 士 (which horizontal is longer);
  - 未 for 末;
  - 己, 已 or 巳 for one another (how far the stroke closes);
  - 干 for 扌's crossing (the original anti-goal).
- **Nudges that steer towards the font's quirks rather than good
  handwriting.** The font is one beautiful version: tolerances come from the
  range of good handwriting, not from distance to the font (the 30° flick).
- **Vague nudges** ("Check the shape of this stroke") when the grader knows
  which part is off and which way to move it.
- **A wall of notes.** The learner sees one nudge at a time.

## The reader

Decided:

- **The fit allows a lot.** The learner's writing is matched to the
  reference with a fit that allows translation, separate horizontal and
  vertical scale, and a little slant (shear). That is wider than today's
  single uniform scale.
- **Strokes are matched one to one**, as free mode does now, so the reader
  can say which stroke is missing, extra, split, joined or out of order.
- **It enforces the rules of writing**, decided with Martin. Each one fails
  the attempt, with a reason:
  - **Count:** every reference stroke written, and no extra strokes.
  - **One continuous stroke each:**
    - a stroke written in pieces fails ("write this as one stroke"; for
      example a 横折 drawn as a separate 横 and 竖);
    - two strokes run together fail ("these are two strokes").
  - **Order:** strokes in the data's order, in free mode as well as guided.
  - **Direction:** each stroke the right way round.
  - **Hooks:** a stroke whose type has a hook (竖钩, 横折钩, 竖提…) must have
    it, in every character, not only where the hook changes the reading. A
    missing hook stops the stroke even in 小.
  - **Extra hooks:** an added hook on a stroke without one stays an
    instructor finding, unless it changes the reading (Claude's call).
- **It judges identity, not beauty.** Beyond the rules, it decides from
  identity features:
  - each stroke the right kind (横, 竖, 撇, 点, 横折, 竖钩…);
  - topology between strokes: crossing, touching or apart, and which stroke
    sticks out past which;
  - arrangement: what is above, below, left and right of what, within the
    character and between its components;
  - **distinguishing proportions**: where the reference makes one stroke
    clearly longer than another and the difference distinguishes characters
    (土/士, 未/末), the learner must keep that ordering.
  - **distinguishing overall shape** (Claude's call): where a confusable
    partner differs mainly in shape (日 is tall, 曰 squat), the generous
    stretch is limited for that character. The learner's width-to-height
    ratio must stay on the right side of the pair. Everywhere else, the
    stretch stays generous.
- **The judge is a reader.** Each feature is judged by whether a reader would
  read differently, not by distance from the font.
- **Its result is pass or fail, with the reason on failure**: which stroke or
  relation would make a reader read something else.

Known tension, for the builder to resolve by measurement:

- Touches are forgiving today: a small gap where the font joins is at most
  close. Yet in 己/已/巳 how far a stroke closes is identity. The reader needs
  to treat a gap as identity only where it distinguishes characters.
- One way in: for each practised character, derive which features matter
  from its confusables. Alternatively, keep a small hand-kept list of
  confusable groups and require their distinguishing features. The builder
  chooses.

## The instructor

Decided:

- **It runs on any attempt the reader passed**, in both modes, and on the
  strokes accepted so far in guided mode.
- **It measures against the learner's own writing.** It works in the reader's
  fit, so placement, size and squash are not errors. Those become their own
  low-priority nudges ("try filling the box").
- **What it looks at:**
  - each stroke's parts: angle, bend and share of the stroke, as
    `src/grader/shape.ts` does now;
  - stroke lengths relative to the learner's other strokes;
  - crossing and joining positions;
  - component size and balance;
  - spacing evenness of parallel strokes;
  - one stroke standing apart from a fit of all the others.
- **Components come from `dictionary.txt` in this repo.** Its `decomposition`
  and `matches` fields map every stroke to its component (铁 = ⿰钅失, strokes
  1–5 are 钅). It is under the LGPL, kept with the data as the first design
  required.
- **Findings are ranked by how much fixing them would improve the
  character.** The top one is shown with a visual: the reference part, drawn
  faintly in the learner's frame over their stroke. The rest are available on
  request.
- **Wording names the part and the direction**: "make the flick flatter",
  "start the 提 further right", "钅 is a little wide". Never "Check the
  shape".
- **Blame goes to the cause.** When several findings share a cause (one
  stroke out of place), the instructor names the cause once.

## Guided mode

Decided with Martin: **stop the learner on real errors, and only on them.**

**A stroke stops** (ink fades, redraw, hint after repeated stops) when:

- it is a different stroke from the next one in order (teaching order is
  what guided mode is for);
- it is drawn backwards;
- its hook is missing;
- it is split into pieces or runs into the next stroke (seen as a stroke
  that covers only part of the expected one, or that also covers the next);
- it fails the reader's question for this stroke:
  - the wrong kind of stroke;
  - a missing or extra crossing or touch where that changes the reading;
  - a protrusion missing where it changes the reading;
  - placed in the wrong component or arrangement relative to the strokes
    already drawn;
  - it breaks a distinguishing proportion with a stroke already drawn (土's
    bottom horizontal drawn shorter than its top one). The later of the two
    strokes is the one stopped, since the earlier one was fine when it was
    drawn (Claude's call).

Because each reader feature is checked as soon as both of its strokes are on
the page, a guided-mode character that reaches its last stroke has passed
the reader. There is no separate failure at the end.

**Everything else is accepted.** The stroke stays, and at most a quiet mark
shows on it (no text, Claude's call). Its findings go to the instructor's
review when the character is done.

**The tolerance is relative to what the learner drew.**

- A stroke's expected place comes from the strokes already on the page. If
  stroke 1 is low, the expected place of stroke 2 moves down with it.
- Where the learner's own strokes and the whole-character fit disagree (an
  early stroke was the odd one out), a stroke passes if it fits either one,
  whichever is kinder.
- Testable property: replaying a correct character after a deliberately
  shifted, shrunk or lengthened early stroke gives the later strokes the same
  stop verdicts as without it.

**At the end of the character, the instructor's review appears**: the
learner's character, the top nudge with its visual, and access to the rest.
Size and placement notes live here too.

**The hint** shows exactly the stroke that was stopped, in the learner's
frame, as now. Stops are rarer, so the automatic hint keeps its current
trigger (after two stops on one stroke).

## Free mode (the pad)

- The learner writes anywhere, at any size, then presses Done.
- **Reader fails:** it says what is wrong, pinned to the stroke. That covers
  a reading problem ("this should cross", "this horizontal should be the
  longer one", "a stroke is missing here") or a broken rule of writing
  ("strokes 3 and 4 are in the wrong order", "write this as one stroke",
  "start at the top", "missed the hook").
- **Reader passes:** the instructor's review, as above.

## Testing

The first design's three layers stay: synthetic handwriting, real recorded
attempts, browser tests. What's new:

- **Reader, must pass:** correct writing under generous distortion:
  - any position on the pad;
  - size from about a third of the box to the full box;
  - horizontal and vertical scale independently, about 0.6–1.6;
  - slant;
  - per-part variation of strokes (the per-part sweep from this session);
  - hand wobble.
- **Reader, must fail:** confusable characters. Each character's reference
  is written as an attempt at its confusable partner, and the reader must
  reject it with the distinguishing reason. Covers 土/士, 未/末, 己/已/巳,
  人/入, 大/犬/太, 日/曰, 干/千/于, 天/夫, 刀/力, 扌/干 and others the
  builder finds. Also the existing mistake categories (missing, extra or
  wrong strokes, broken crossings, swapped order, reversed strokes, dropped
  hooks), plus two new ones:
  - a stroke split in two (横折 as 横 + 竖);
  - two strokes joined into one (口's first two strokes in one movement).
- **Instructor, inject one flaw and check the top nudge names it.** Take a
  correct character, add one known flaw (a steep flick, a long 提, 钅 too
  wide, crowded horizontals), and check that the top nudge names that flaw
  and that part.
- **No accumulation:** the guided-mode property above, across a sample of
  characters.
- **Real attempts:** every logged attempt (`practice/logs/`) is replayed.
  Attempts whose only problems are style (铁's flicks, 仿's 撇) must pass
  the reader. `practice/test/real/` holds labelled ones.
- **Martin's checkpoint:** after the reader works on the pad, Martin writes a
  couple of dozen characters badly but legibly, and a few illegibly. The
  reader's verdicts are compared with his.

## Constraints

- Everything in the first design's constraints still holds:
  - the grader has no dependency on the page;
  - simplified characters only;
  - `graphics.txt` stays drop-in compatible;
  - ink is never snapped;
  - commits as `martinkess@gmail.com`.
- Reuse what exists where it fits:
  - the part-by-part shape comparison (`src/grader/shape.ts`);
  - relations, with ink joins from the outlines (`relations.ts`,
    `outline.ts`);
  - the stroke types from cnchar-order;
  - the Hungarian assignment (`free.ts`);
  - the bench, logs and the variations page.

## Decisions made by Claude (Martin to check)

- An adaptive personal bar is out of scope; the strictness dial stays.
- The strictness dial no longer moves the reader. The reader's tolerances
  are fixed by what a reader would read. The dial sets how picky the
  instructor is (how small a flaw is still worth a nudge) and when the
  automatic hint appears.
- 日/曰-style pairs are told apart by limiting the stretch for those
  characters only.
- In guided mode, a broken distinguishing proportion stops the later of the
  two strokes. A character that reaches its last stroke has passed the
  reader.
- An added hook on a stroke that has none is an instructor finding, not a
  failure, unless it changes the reading.
- Accepted strokes in guided mode get at most a quiet mark, no text. Text
  waits for the end-of-character review.
- The automatic hint keeps its trigger of two stops on one stroke.
- Components come from `dictionary.txt`'s `decomposition` and `matches`.

## Left to the builder

- **The reader's fit:** how much slant, and robust fitting so one odd stroke
  doesn't distort it.
- **How the reader's identity features are derived** for a character, and
  how confusables are found or listed.
- **How "relative to what the learner drew" is computed in guided mode**:
  local neighbours, a robust fit, or both.
- **The instructor's improvement measure** and its ranking.
- **Wording of nudges and the form of the visual.**
- **What happens to today's `close` severity**, which partly overlaps the
  instructor's findings.
- **Whether the per-stroke checks (`checks.ts`, `relationCheck.ts`) are
  reshaped into reader features and instructor findings, or replaced.**
