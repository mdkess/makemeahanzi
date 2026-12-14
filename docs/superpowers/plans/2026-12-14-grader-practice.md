# Stroke Grader and Practice Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A DOM-free TypeScript stroke grader plus a local practice page (Guided and Free modes) for writing one simplified Chinese character at a time and feeling how the grading behaves.

**Architecture:** `practice/` is a Vite + TypeScript project inside the fork. `src/grader/` is pure TypeScript with no DOM or package imports. It turns `graphics.txt` entries into a prepared `Reference` (trimmed medians, end hooks, stroke relationships) and grades learner strokes in the learner's own frame. `src/page/` renders a single SVG writing surface and wires up controls. `src/bench/` generates synthetic handwriting to measure the grader. A data script splits `graphics.txt` into per-character JSON and builds the random pool from Unihan.

**Tech Stack:** Node 22, TypeScript 7, Vite 8, Vitest 5, @playwright/test 1.66, fflate (dev-only, for unzipping Unihan). No UI framework.

**Spec:** `docs/superpowers/specs/2026-12-14-grader-practice-design.md`

## Global Constraints

- Everything new lives under `practice/`. Do not modify `graphics.txt`, `dictionary.txt`, `COPYING`, `APL`, `LGPL` or anything else at the repo root, apart from `.gitignore`.
- `practice/src/grader/**` must not import from `src/page`, `src/bench`, any npm package, or any DOM/browser API. Enforced by a test in Task 2.
- **Coordinates.** Reference and learner points are both in **box units**: a 1024 × 1024 square, origin top-left, y increasing downward. A `graphics.txt` point `[x, y]` becomes `{x, y: 900 - y}`. The page converts pointer pixels to box units, so resizing never changes stored strokes.
- `Frame` maps reference → learner: `learner = scale * ref + (tx, ty)`. The default frame is `{scale: 1, tx: 0, ty: 0}`.
- Learner ink is drawn 40 box units wide (`INK_HALF_WIDTH = 20`). It is **never snapped** to the reference.
- The data's stroke order is the only accepted order.
- Crossings and protrusion are strict (**wrong**). A gap where the reference touches is at most **close**. Touch is judged on inked width.
- Size and position notes appear only at the end of a character, never on a single stroke.
- The random pool is the characters whose Unihan `kTGH` value is `2013:N` with N ≤ 3500, that exist in `graphics.txt`, and that aren't flagged locally.
- Haptics only through `navigator.vibrate`, called only if it exists.
- The dev server listens on all interfaces (`server.host: true`), so a phone or iPad on the LAN can open it.
- Grader test cases are language-neutral JSON in `practice/fixtures/`.

## Review Focus

1. **Taps and dots.** A tap with 1–2 points, or a tiny 点 stroke, must be graded (usually as close or wrong), not crash or be silently dropped. Test in Task 5.
2. **Pointer interruptions.** `pointercancel`, leaving the surface mid-stroke, or a second finger or palm while writing should end the current stroke cleanly and ignore the extra pointer. Test in Task 7.
3. **Bad character input.** A character not in the data, a Latin letter, an empty box, or several pasted characters should show a clear message, and the page should keep working. Test in Task 7.
4. **Resize or rotation mid-character.** Drawn strokes stay aligned with the surface, since storage is in box units. Test in Task 7.
5. **Point density.** Very fast strokes (sparse points) and very slow strokes (many duplicate points) should grade the same as a normal stroke along the same path. Test in Task 5.

## File Structure

```
practice/
  package.json  tsconfig.json  vite.config.ts  playwright.config.ts  index.html
  .gitignore                      # node_modules, .cache, public/data/chars, test-results
  scripts/build-data.mjs          # graphics.txt → public/data/chars/<cp>.json; Unihan → public/data/pool.json
  public/data/pool.json           # committed; common simplified characters in kTGH order
  src/grader/
    types.ts       # shared types
    geometry.ts    # resample, length, angles, closest approach, Fréchet, mean aligned distance
    reference.ts   # raw → Reference: coordinate flip, start/end tail trim, end hooks, relations
    relations.ts   # classifyPair (shared by reference + learner)
    frame.ts       # fitFrame, toRef, toUser, bbox frame
    strictness.ts  # thresholds(strictness)
    messages.ts    # MessageId → text, priority order
    checks.ts      # per-stroke checks
    relationCheck.ts
    guided.ts      # Guided-mode state machine (pure)
    hungarian.ts
    free.ts        # Free-mode grading
    notes.ts       # end-of-character size/position notes
    index.ts       # public exports
  src/page/
    main.ts  surface.ts  render.ts  data.ts  attempt.ts  haptics.ts  debug.ts  style.css
  src/bench/
    rng.ts  synth.ts  bench.ts
  test/
    helpers.ts  *.test.ts
  e2e/
    practice.spec.ts
  fixtures/
    *.json
```

---

### Task 1: Project scaffold and data build

**Files:**
- Create: `practice/package.json`, `practice/tsconfig.json`, `practice/vite.config.ts`, `practice/index.html`, `practice/.gitignore`, `practice/scripts/build-data.mjs`, `practice/test/helpers.ts`, `practice/test/data.test.ts`
- Create (generated, committed): `practice/public/data/pool.json`
- Modify: `.gitignore` (root): add `practice/node_modules/`

**Interfaces:**
- Produces: `npm run build-data`; files `public/data/chars/<codepoint-decimal>.json` (one `RawCharacter` each, the `graphics.txt` line unchanged); `public/data/characters.json` (string array of every character); `public/data/pool.json` (string array, kTGH order); `test/helpers.ts` exports `loadRaw(ch: string): RawCharacter`, reading `public/data/chars`.

- [ ] **Step 1: Scaffold.** `package.json` scripts: `build-data` (`node scripts/build-data.mjs`), `predev` and `pretest` (`node scripts/build-data.mjs --if-missing`), `dev` (`vite`), `test` (`vitest run`), `e2e` (`playwright test`). devDependencies: `typescript@^7`, `vite@^8`, `vitest@^5`, `@playwright/test@^1.66`, `fflate`. `tsconfig`: `strict`, `noUncheckedIndexedAccess`, `module: esnext`, `target: es2022`. `vite.config.ts`: `server.host: true`, `test.include: ['test/**/*.test.ts']`.

- [ ] **Step 2: Write the failing test** `test/data.test.ts`

```ts
import { readFileSync } from 'node:fs';
import { loadRaw } from './helpers';
const pool: string[] = JSON.parse(readFileSync('public/data/pool.json', 'utf8'));
test('pool is common simplified characters', () => {
  expect(pool.length).toBeGreaterThan(3000);
  expect(pool.length).toBeLessThanOrEqual(3500);
  expect(pool).toContain('人'); expect(pool).toContain('打'); expect(pool).toContain('学');
  expect(pool).not.toContain('學');
  expect(pool.indexOf('人')).toBeLessThan(pool.indexOf('打'));
});
test('per-character files round-trip graphics.txt', () => {
  const r = loadRaw('打');
  expect(r.character).toBe('打'); expect(r.strokes).toHaveLength(5); expect(r.medians).toHaveLength(5);
});
```

- [ ] **Step 3: Run** `cd practice && npx vitest run test/data.test.ts`. Expected: FAIL (no data).

- [ ] **Step 4: Implement `scripts/build-data.mjs`.**
  - Read `../graphics.txt` and write each line to `public/data/chars/${cp}.json`, where `cp = ch.codePointAt(0)`. Also write `characters.json`.
  - Download `https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip` to `.cache/Unihan.zip` if it's not cached. Unzip `Unihan_OtherMappings.txt` with fflate. Take lines matching `^U\+([0-9A-F]+)\tkTGH\t2013:(\d+)`, keep N ≤ 3500 and characters in `graphics.txt`, sort by N, and write `pool.json`.
  - `--if-missing` exits early if `public/data/chars/20154.json` (人) and `pool.json` exist.

- [ ] **Step 5: Run** `npm run build-data && npx vitest run test/data.test.ts`. Expected: PASS.

- [ ] **Step 6: Commit.** `git add practice .gitignore && git commit -m "practice: scaffold and data build"`

---

### Task 2: Types and geometry

**Files:**
- Create: `src/grader/types.ts`, `src/grader/geometry.ts`, `test/geometry.test.ts`, `test/purity.test.ts`

**Interfaces:**
- Produces (`types.ts`):

```ts
export interface Point { x: number; y: number }
export interface TimedPoint extends Point { t: number }
export interface RawCharacter { character: string; strokes: string[]; medians: [number, number][][] }
export type Severity = 'ok' | 'close' | 'wrong';
export type RelationKind = 'cross' | 'tee' | 'touch';
export interface Relation { a: number; b: number; kind: RelationKind; ta: number; tb: number }
// For 'tee', `a` is the stroke whose END lies on `b`. ta/tb ∈ [0,1] = fraction of length along each stroke.
export interface EndHook { turnDeg: number; sign: 1 | -1; tailLength: number }
export interface RefStroke { index: number; median: Point[]; length: number; endHook: EndHook | null }
export interface Reference { character: string; outlines: string[]; strokes: RefStroke[]; relations: Relation[] }
export interface Frame { scale: number; tx: number; ty: number }
export type CheckName = 'direction' | 'wrongStroke' | 'relation' | 'hook' | 'start' | 'end' | 'length' | 'shape';
export interface Feedback { id: MessageId; text: string; severity: Severity; anchor: Point | null } // anchor in learner box units
export interface CheckResult { check: CheckName; score: number; severity: Severity; feedback: Feedback | null; detail?: Record<string, number> }
export interface StrokeGrade { refIndex: number; severity: Severity; checks: CheckResult[]; feedback: Feedback | null }
export interface GradeOptions { strictness?: number; inkHalfWidth?: number; shapeMetric?: 'frechet' | 'meanAligned' }
export type { MessageId } from './messages';
```

- Produces (`geometry.ts`): `dist(a,b)`, `polylineLength(p: Point[]): number`, `resample(p: Point[], n: number): Point[]` (n points evenly spaced by arc length; a single point or zero-length input returns n copies of it), `dedupe(p)`, `pointAt(p, t): Point` (t is a fraction of length), `angleOf(a,b): number` (radians), `wrapAngle(rad)`, `turnDeg(a: Point, b: Point, c: Point): number` (signed), `closestApproach(a: Point[], b: Point[]): {dist: number; ta: number; tb: number}` (exact segment-to-segment, returns length fractions), `frechet(a: Point[], b: Point[]): number` (discrete), `meanAligned(a: Point[], b: Point[]): number` (mean distance after resampling both to 32 points), `normalizeCurve(p: Point[]): Point[]` (resample to 32, centroid at origin, scale to RMS radius 1), `bbox(points: Point[]): {minX; minY; maxX; maxY}`.

- [ ] **Step 1: Write failing tests** in `test/geometry.test.ts`:
  - `resample` of `[(0,0),(10,0)]` to 11 gives x = 0,1,…,10. Resampling a 1-point input to 5 gives 5 copies.
  - `closestApproach` of an X shape (`(0,0)-(10,10)` and `(0,10)-(10,0)`) gives `dist≈0, ta≈0.5, tb≈0.5`. For parallel lines 5 apart, `dist≈5`.
  - `frechet(p, p) === 0`. Frechet of a line against the same line shifted by 3 equals 3.
  - `turnDeg((0,0),(1,0),(1,1))` is +90 and `turnDeg((0,0),(1,0),(1,-1))` is −90 (y-down screen convention, documented in a code comment).
  - `normalizeCurve` output has centroid ≈ (0,0) and RMS radius ≈ 1.

- [ ] **Step 2: Write** `test/purity.test.ts`: glob `src/grader/*.ts`, and fail if any file has an `import` whose specifier doesn't start with `./`, or mentions `document`, `window` or `navigator`.

- [ ] **Step 3: Run** `npx vitest run test/geometry.test.ts test/purity.test.ts`. Expected: FAIL.

- [ ] **Step 4: Implement `geometry.ts` and `types.ts`.** Create `messages.ts` with just the `MessageId` type for now; Task 4 fills it in.

- [ ] **Step 5: Run** the same command. Expected: PASS.

- [ ] **Step 6: Commit.** `"grader: types and geometry"`

---

### Task 3: Reference preparation (trim, end hooks, relations)

**Files:**
- Create: `src/grader/reference.ts`, `src/grader/relations.ts`, `test/reference.test.ts`

**Interfaces:**
- Consumes: Task 2 geometry and types.
- Produces: `prepareReference(raw: RawCharacter): Reference`; `classifyPair(a: Point[], b: Point[], touchDist: number): {kind: RelationKind; first: 'a' | 'b'; ta: number; tb: number} | null` (`first` says which input is the relation's `a` for tees); `trimStartHook(m: Point[]): Point[]`; `trimEndTail(m: Point[]): Point[]`; `detectEndHook(m: Point[], minTurnDeg = 60): EndHook | null`; constants `REF_HALF_WIDTH = 30` and `REF_TOUCH_DIST = 68`.

- [ ] **Step 1: Write failing tests**, using `loadRaw` and the values measured from the real data:
  - For every stroke of 人, 何, 什 and 打 after preparation, the first segment is within 30° of the direction from the first point to the point 30% along the stroke.
  - `endHook` is non-null for 打 strokes 2 and 5, 小 stroke 1, 了 stroke 2, 戈 stroke 2, 心 stroke 2, 子 stroke 2, 水 stroke 1 and 找 stroke 2 (1-based).
  - `endHook` is null for 打 strokes 1, 3 and 4, 土 stroke 2, 士 stroke 2, 口 stroke 2 and 我 stroke 2.
  - Relations of 打: one between strokes 2 and 1 (0-based 1 and 0) with `kind 'cross'` and the vertical's `t` in (0.15, 0.5).
  - Relations of 干: (0-based) strokes 2 and 0 have `kind 'tee'` with `a = 2`, and strokes 2 and 1 have `kind 'cross'`.
  - Relations of 口: no `'cross'`, and at least two relations of kind `'touch'` or `'tee'`.
  - Relations of 十: exactly one, a `'cross'`.

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement.** Flip coordinates (`y → 900 − y`). For each median, apply `trimStartHook`, then `trimEndTail`, then `detectEndHook`. Relations: run `classifyPair` on every stroke pair with `REF_TOUCH_DIST`.

  - **`trimStartHook`** (spec rule): while the median has more than 3 points, the first segment is shorter than 20% of the total length, and its direction deviates more than 30° from the direction from point 1 to the point about 30% along, drop point 0.
  - **`trimEndTail`**: while there are more than 2 points, the last segment is under 45 units long, and it turns more than 30° from the segment before it, drop the last point.
  - **`detectEndHook`**: let `final` be the direction of the last segment. Walk backwards from the end, accumulating length. At the first earlier segment whose direction differs from `final` by at least `minTurnDeg`, stop. It's a hook if the accumulated length is ≥ 50 and ≤ `min(0.35 × length, 320)`. Record `turnDeg`, the turn's sign (+1 or −1) and `tailLength` = the accumulated length.
  - **`classifyPair`**: take `closestApproach`; if `dist > touchDist`, return null. Each stroke "ends" at the contact if its t is within `max(0.08, (touchDist / 2) / length)` of 0 or 1.
    - Neither stroke ends there: `cross`.
    - Exactly one ends there: `tee`, with that stroke first.
    - Both end there: `touch`.
    - If `dist > 4` (no real intersection) but neither ends there, classify it as `touch`.

- [ ] **Step 4: Run.** Expected: PASS. If one of the listed hook characters fails, print its tail geometry before changing a threshold. The thresholds came from measuring these exact characters.

- [ ] **Step 5: Commit.** `"grader: prepare reference (trim, hooks, relations)"`

---

### Task 4: Frame, strictness and messages

**Files:**
- Create: `src/grader/frame.ts`, `src/grader/strictness.ts`, `src/grader/messages.ts` (complete it), `test/frame.test.ts`

**Interfaces:**
- Produces:
  - `fitFrame(pairs: {ref: Point[]; user: Point[]}[]): Frame`: closed-form least squares for uniform scale plus translation, over corresponding points after resampling each pair to 16 points.
  - `bboxFrame(ref: Point[][], user: Point[][]): Frame`: maps the reference bbox center to the user bbox center, scaled by the ratio of the bbox diagonals.
  - `toRef(f, p)`, `toUser(f, p)`, `mapStroke(f, pts, dir: 'toRef' | 'toUser')`.
  - `thresholds(s = 0.5): Thresholds`: linear interpolation between `LENIENT` (s = 0) and `STRICT` (s = 1). Values (lenient → strict):

    | field | lenient | strict |
    |---|---|---|
    | `posClose` (ref units) | 90 | 40 |
    | `posWrong` | 200 | 100 |
    | `lenClose` (allowed ratio band, as [lo, hi]) | [0.65, 1.5] | [0.85, 1.18] |
    | `lenWrong` | [0.4, 2.5] | [0.6, 1.6] |
    | `shapeClose` (normalized Fréchet) | 0.35 | 0.2 |
    | `shapeWrong` | 0.6 | 0.4 |
    | `hookTurnMin` (degrees) | 30 | 50 |
    | `autoHintAfter` (misses) | 3 | 2 |
    | `untrustedPosFactor` | 2.5 | 2.0 |

    Round `autoHintAfter` to an integer. At s = 0.5 it rounds to 2, matching the spec's default.
  - `messages.ts`: `MessageId` union, `text(id: MessageId, args?: {n?: number; m?: number; dir?: 'higher'|'lower'|'left'|'right'|'up'|'down'}, severity?: Severity): string`, and `PRIORITY: MessageId[]`. Exact copy:

    | id | text |
    |---|---|
    | `direction` | "Wrong direction — start from the other end" |
    | `wrongStroke` | "That looks like stroke {n} — this one comes first" |
    | `shouldCross` | "This stroke should cross stroke {n}" |
    | `shouldNotCross` | "This stroke shouldn't cross stroke {n}" |
    | `shouldStickOut` | "This stroke should stick out past stroke {n}" |
    | `shouldNotStickOut` | "This stroke shouldn't stick out past stroke {n}" |
    | `shouldTouch` | "Should touch stroke {n}" |
    | `missedHook` | "Missed the hook" |
    | `extraHook` | "No hook on this stroke" |
    | `start` | "Start a bit {dir}" (close) / "Start {dir}" (wrong) |
    | `end` | "End a bit {dir}" (close) / "End {dir}" (wrong) |
    | `tooShort` | "Too short" |
    | `tooLong` | "Too long" |
    | `shape` | "Check the shape of this stroke" |
    | `order` | "Strokes {n} and {m} are in the wrong order" |
    | `missing` | "Stroke {n} is missing" |
    | `extra` | "Extra stroke" |
    | `small` / `large` | "You're writing small" / "You're writing large" |
    | `drift` | "Your character is drifting {dir}" (dir becomes left/right/up/down) |

    `PRIORITY` is the order above. The top feedback for a stroke is the most severe one (`wrong` beats `close`), with ties broken by `PRIORITY`.

- [ ] **Step 1: Write failing tests:**
  - `fitFrame` recovers `{scale: 0.5, tx: 100, ty: 40}` to within 1e-6 from two strokes transformed that way.
  - `toRef(toUser(p))` equals p.
  - `thresholds(0).posWrong === 200`, `thresholds(1).posWrong === 100`, `thresholds(0.5).autoHintAfter === 2`.
  - `text('start', {dir: 'higher'}, 'wrong')` is "Start higher", and `text('start', {dir: 'higher'}, 'close')` is "Start a bit higher". `text('order', {n: 3, m: 4})` is "Strokes 3 and 4 are in the wrong order".

- [ ] **Step 2: Run** and expect FAIL. **Step 3: Implement.** **Step 4: Run** and expect PASS. **Step 5: Commit** `"grader: frame, strictness, messages"`.

---

### Task 5: Per-stroke checks

**Files:**
- Create: `src/grader/checks.ts`, `src/bench/rng.ts`, `src/bench/synth.ts` (correct-stroke generator only; Task 10 extends it), `test/checks.test.ts`

**Interfaces:**
- Consumes: `Reference`, `Frame`, `thresholds`, `text`.
- Produces:
  - `gradeStroke(ref: Reference, refIndex: number, user: TimedPoint[], frame: Frame, frameTrusted: boolean, opts: GradeOptions): StrokeGrade`. Runs `direction`, `start`, `end`, `length` (only if `frameTrusted`), `shape` and `hook`, all in ref space via `mapStroke(frame, user, 'toRef')`. Anchors map back to learner space.
  - `rng.ts`: `mulberry32(seed): () => number`.
  - `synth.ts`: `writeStroke(median: Point[], rand, opts?: {wobble?: number; overshoot?: number; points?: number; msPerPoint?: number}): TimedPoint[]` (defaults: wobble 10, overshoot 12, points 40, msPerPoint 8).

  Check definitions (`detail` records the raw numbers):
  - **direction**: `meanAligned(user, ref)` vs `meanAligned(reverse(user), ref)`. Wrong if reversed < 0.7 × forward. Otherwise ok.
  - **start / end**: distance from the user's endpoint to the reference's. Close if > `posClose`, wrong if > `posWrong`, each multiplied by `untrustedPosFactor` when the frame isn't trusted. `dir` is the dominant axis of the needed correction, e.g. user too low → "higher".
  - **length**: user length / ref length against the `lenClose` and `lenWrong` bands → `tooShort` / `tooLong`.
  - **shape**: the chosen metric (`frechet` by default) on `normalizeCurve` of both. Close if > `shapeClose`, wrong if > `shapeWrong`.
  - **hook**: if the ref stroke has `endHook`, run `detectEndHook(user, hookTurnMin)` with the same sign. If it's missing → wrong `missedHook`. If the ref has no hook and `detectEndHook(user, 70)` finds one with `tailLength ≥ 40` → close `extraHook`.
  - A user stroke with fewer than 2 distinct points after `dedupe` gets `start` and `end` checks only. Its shape and length are wrong `tooShort`. It must not throw.

- [ ] **Step 1: Write failing tests** with `const R = prepareReference(loadRaw('打'))` and `const I = {scale: 1, tx: 0, ty: 0}`:
  - `gradeStroke(R, 0, writeStroke(R.strokes[0].median, mulberry32(1)), I, true, {})` has severity `'ok'`.
  - The reversed stroke 0 is `'wrong'` with feedback id `direction`.
  - Stroke 1 with its last `tailLength` cut off is `'wrong'` with `missedHook`.
  - Stroke 0 shifted down by 160 is `'wrong'` with id `start` and text "Start higher". Shifted down by 80, it's `'close'` with "Start a bit higher".
  - Stroke 0 shortened to 45% of its length is `'wrong'`, and its `length` check is `'wrong'` with id `tooShort`. The top message may be `end`, because the end also moved.
  - All five 打 strokes written via `writeStroke` then mapped with `{scale: 0.5, tx: 300, ty: 200}`, graded with that frame, are all `'ok'`.
  - **Review Focus 1:** a single-point stroke and a 2-point 6-unit stroke on 打 stroke 0 return a `StrokeGrade` without throwing, with severity ≠ `'ok'`.
  - **Review Focus 5:** one dense path per stroke, subsampled to 16 points and also densified to 400 points (every point duplicated), gives the same severity as at 40 points, for all strokes of 人, 打 and 我.

- [ ] **Step 2: Run** and expect FAIL. **Step 3: Implement.** **Step 4: Run** and expect PASS. **Step 5: Commit** `"grader: per-stroke checks"`.

---

### Task 6: Relation checks and Guided mode

**Files:**
- Create: `src/grader/relationCheck.ts`, `src/grader/guided.ts`, `src/grader/notes.ts`, `src/grader/index.ts`, `test/guided.test.ts`

**Interfaces:**
- Consumes: Tasks 2–5.
- Produces:
  - `checkRelations(ref: Reference, k: number, userByRef: (Point[] | null)[], inkHalfWidth: number): CheckResult[]`. Checks reference relations between stroke k and every already-drawn stroke j, plus crossings the learner made that the reference doesn't have. User pairs are classified with `classifyPair(…, 2 * inkHalfWidth)` in learner space.

    | reference | user | result |
    |---|---|---|
    | cross | tee or touch | wrong `shouldStickOut` (n = j+1) |
    | cross | none | wrong `shouldCross` |
    | tee | cross | wrong `shouldNotStickOut` |
    | tee or touch | none | close `shouldTouch` |
    | none | cross | wrong `shouldNotCross` |
    | same kind | | ok |

  - `GuidedState = { ref: Reference; accepted: (TimedPoint[] | null)[]; current: number; misses: number; frame: Frame; frameTrusted: boolean }`
  - `startGuided(ref: Reference): GuidedState`
  - `gradeGuidedStroke(state: GuidedState, stroke: TimedPoint[], opts: GradeOptions): { grade: StrokeGrade; state: GuidedState; showHint: boolean; done: boolean }`
    - Grade = `gradeStroke` + `checkRelations`. Overall severity is the worst of the two.
    - Wrong-stroke rule: if a later reference stroke scores a strictly lower `meanAligned` distance in ref space and its own `gradeStroke` isn't wrong → wrong `wrongStroke` (n = that stroke's number).
    - On ok or close, accept the stroke, advance, reset misses, and refit the frame with `fitFrame` over all accepted strokes once there are at least 2 (then `frameTrusted = true`).
    - On wrong, increment misses. `showHint` is true when `misses >= thresholds(s).autoHintAfter`.
  - `hintPath(state: GuidedState): Point[]`: the current reference median mapped into the learner frame.
  - `characterNotes(ref: Reference, frame: Frame): Feedback[]` (in `notes.ts`):
    - `small` if scale < 0.65, `large` if scale > 1.15.
    - `drift` if the center of the reference medians' bbox, mapped through `frame`, lands more than 154 box units (15%) from where the default frame puts it, with the dominant axis as `dir`.
    - Severity is close.
  - `index.ts` re-exports the public API.

- [ ] **Step 1: Write failing tests:**
  - Write all of 打 in order via `writeStroke`: every result is ok or close, and the last has `done: true`.
  - **扌 → 干:** write 打 strokes 1 and 2, but move stroke 2 (the vertical) so it starts on stroke 1's centerline. Stroke 2 is `'wrong'` with `shouldStickOut`, n = 1.
  - Drawing 打's stroke 4 when stroke 2 is expected gives `wrongStroke`, n = 4.
  - Draw 口 with stroke 1 shifted left by 45 so the corner leaves a gap wider than the ink: stroke 2 is at most `'close'` (`shouldTouch`), never `'wrong'`.
  - After two strokes of 打 written at scale 0.5 in the top-left, `hintPath` for stroke 3 lies entirely inside x < 560 and y < 560.
  - Two wrong attempts give `showHint: true` at strictness 0.5, and `false` after one.
  - `characterNotes` with `{scale: 0.5, tx: 0, ty: 0}` includes `small` and `drift`.

- [ ] **Step 2: Run** and expect FAIL. **Step 3: Implement.** **Step 4: Run** and expect PASS. **Step 5: Commit** `"grader: relations and guided mode"`.

---

### Task 7: Practice page, Guided mode (first playable)

**Files:**
- Create: `index.html` (fill in), `src/page/main.ts`, `surface.ts`, `render.ts`, `data.ts`, `attempt.ts`, `haptics.ts`, `debug.ts`, `style.css`, `playwright.config.ts`, `e2e/practice.spec.ts`

**Interfaces:**
- Consumes: the `src/grader/index.ts` API.
- Produces DOM element ids that the e2e tests rely on: `#char-input`, `#random`, `#mode` (select, `guided` / `free`), `#strictness` (range 0–1, step 0.05, default 0.5), `#outline` (checkbox), `#hint`, `#retry`, `#next`, `#done` (Free only), `#debug-toggle`, `#save-attempt`, `#flag`, `#message` (status text), and `svg#surface` (viewBox `0 0 1024 1024`) with groups `#g-outline`, `#g-ink`, `#g-hint`, `#g-notes`, `#g-overlay`. Ink paths get `data-stroke` (user order) and `class` `ok`, `close`, `wrong` or `fading`.
- `data.ts`: `loadCharacter(ch): Promise<Reference | null>`, `randomCharacter(): Promise<string>`, `flagged(): Set<string>`, `flag(ch, note)`. Flags go in `localStorage['practice.flags']`; every storage access is wrapped in try/catch.
- `attempt.ts`: `downloadAttempt(attempt: AttemptFile)`, where `AttemptFile = { character; mode; strictness; strokes: TimedPoint[][]; expected?: { strokes: { severity: Severity; messageId?: MessageId }[]; character?: Severity } }`. This is the fixture schema of Task 10.

Behavior (spec §Guided mode):
- **Ink.** Draw the live stroke as a `polyline` with stroke width 40, round caps. On pen-up:
  - **ok**: keep it, call `vibrate(10)`.
  - **close**: keep it, show the feedback text near its anchor in `#g-notes`, call `vibrate(20)`.
  - **wrong**: add `fading` (CSS opacity transition 600 ms, then remove), show the text, call `vibrate([30, 40, 30])`.
- **Hint.** When `showHint` is true or `#hint` is clicked, animate `hintPath` once in `#g-hint`: a stroke-dashoffset draw over 700 ms in writing direction, fading out after 1 s.
- **Done.** Show `#g-overlay`: the reference outlines faint, transformed by the frame. The transform maps font space to learner space: `translate(tx,ty) scale(s)` applied after the font flip `scale(1,-1) translate(0,-900)`. Also show `characterNotes` and the top 2 notes from the character's strokes.
- **Outline toggle** shows the reference outlines in the default frame in `#g-outline`.
- **Input.** Pointer events on `svg#surface` with `touch-action: none`. Track only the first `pointerId` and ignore others while it's down. `pointercancel` and `pointerleave` end the stroke and grade what was captured. Convert to box units with `getScreenCTM().inverse()`.
- **Character input.** Exactly one character that's in `characters.json` loads it. Anything else shows "Type a single Chinese character from the dataset" in `#message` and keeps the current character. Random chooses from the pool minus flagged characters.
- **Flag.** `#flag` reveals an inline text field `#flag-note` and a confirm button `#flag-confirm`. No browser dialogs. Confirming calls `flag(ch, note)` and loads a random character.
- **Debug panel.** Lists every `CheckResult` of the last stroke (check, score, severity, detail) and the frame. Each stroke row has a severity select prefilled with the grader's verdict. `#save-attempt` writes those (possibly corrected) labels into `expected`.

- [ ] **Step 1: Write failing e2e tests** in `e2e/practice.spec.ts`. Use `playwright.config.ts` with webServer `npm run dev -- --port 5199`. A helper `draw(page, pts: Point[])` maps box units to screen pixels using the SVG's bounding box, then calls `page.mouse.down/move/up`.
  - Load 人 and draw both reference medians. Two ink paths remain with class `ok` or `close`, and `#g-overlay` becomes visible.
  - Draw 人's stroke 1 reversed: the ink gets `fading`, and `#g-notes` contains "Wrong direction".
  - **Review Focus 3:** typing "A", "", "學學" or "𠀀" into `#char-input` shows the message text, and a correct stroke still grades afterwards.
  - **Review Focus 2:** use `page.dispatchEvent` to send a second `pointerdown` with a different `pointerId` mid-stroke. Exactly one ink path results. A `pointercancel` mid-stroke produces one graded path.
  - **Review Focus 4:** draw stroke 1 of 人, resize the viewport from 1000×900 to 500×900, then draw stroke 2 at the new scale. It grades `ok` or `close`.

- [ ] **Step 2: Run** `npx playwright install chromium && npm run e2e`. Expected: FAIL.

- [ ] **Step 3: Implement** the page modules.

- [ ] **Step 4: Run** `npm run e2e && npm test`. Expected: PASS.

- [ ] **Step 5: Manual check.** Run `npm run dev` and open the LAN URL Vite prints on a phone. Write 人 with a finger: the page doesn't scroll, and the ink follows the finger.

- [ ] **Step 6: Commit** `"practice: guided mode page"`. **Tell Martin it's playable.**

---

### Task 8: Free-mode grading

**Files:**
- Create: `src/grader/hungarian.ts`, `src/grader/free.ts`, `test/free.test.ts`

**Interfaces:**
- Produces:
  - `hungarian(cost: number[][]): number[]`: the assignment of rows to columns minimizing total cost, for a square matrix.
  - `FreeResult = { assignment: (number | null)[]; grades: (StrokeGrade | null)[]; missing: number[]; orderIssues: Feedback[]; extra: number[]; frame: Frame; notes: Feedback[] }`. Indexed by user stroke. `missing` and `extra` hold reference and user indices.
  - `gradeFree(ref: Reference, strokes: TimedPoint[][], opts: GradeOptions): FreeResult`. The algorithm:
    1. Start from `frame = bboxFrame(ref medians, user strokes)`.
    2. Cost[u][r] = `min(meanAligned(fwd), meanAligned(rev))` in ref space.
    3. Pad to square with a dummy cost of 300, then run `hungarian`. Matches with cost > 300 become missing or extra.
    4. Refit `frame = fitFrame(matched pairs)` and repeat steps 2–3 once.
    5. Grade each matched stroke with `gradeStroke` (frameTrusted = true) and `checkRelations`, where `userByRef` holds all matched strokes.
    6. `orderIssues`: walk the matched user strokes in drawing order. For each adjacent pair whose reference indices decrease, add `order` with n and m being the two reference numbers, smaller first.
    7. Missing strokes get a `missing` feedback. Extra strokes get `extra` (wrong).
    8. `notes = characterNotes(ref, frame)`.

- [ ] **Step 1: Write failing tests:**
  - `hungarian([[4,1,3],[2,0,5],[3,2,2]])` returns `[1,0,2]`.
  - 打 written in order at scale 0.6 with an offset: every grade is ok or close, with no order issues, missing or extra strokes.
  - 打 with strokes 3 and 4 (1-based) swapped in drawing order: `orderIssues` has text "Strokes 3 and 4 are in the wrong order", and both strokes still match correctly.
  - 打 without stroke 3: `missing = [2]`.
  - 打 plus one extra random stroke: `extra` has length 1.
  - The 扌→干 version of 打: stroke 2's grade is wrong with `shouldStickOut`.

- [ ] **Step 2: Run** and expect FAIL. **Step 3: Implement.** **Step 4: Run** and expect PASS. **Step 5: Commit** `"grader: free mode"`.

---

### Task 9: Free-mode page

**Files:**
- Modify: `src/page/main.ts`, `src/page/render.ts`, `e2e/practice.spec.ts`

**Interfaces:**
- Consumes: `gradeFree`.

Behavior (spec §Free mode):
- No grading until `#done`.
- Then tint each ink path by severity and pin each stroke's feedback text at its anchor.
- List `orderIssues`, missing and extra strokes, and notes in `#message`.
- Show the overlay as in Guided mode.
- A **Replay** button (`#replay`) animates the learner's strokes in their drawn order beside the reference medians in the correct order, both as stroke-dashoffset draws at 400 ms per stroke.
- `#retry` clears the surface.

- [ ] **Step 1: Write failing e2e tests.** In Free mode, draw 打 with strokes 3 and 4 swapped, then press Done: `#message` contains "Strokes 3 and 4 are in the wrong order", and every ink path has an `ok`, `close` or `wrong` class. `#retry` empties `#g-ink`.
- [ ] **Step 2: Run** and expect FAIL. **Step 3: Implement.** **Step 4: Run** `npm run e2e`, expecting PASS. **Step 5: Commit** `"practice: free mode page"`.

---

### Task 10: Synthetic bench and golden fixtures

**Files:**
- Modify: `src/bench/synth.ts`
- Create: `src/bench/bench.ts`, `test/bench.test.ts`, `test/fixtures.test.ts`, `scripts/make-fixtures.ts` (run with `npx tsx`; add `tsx` to devDependencies), `fixtures/*.json`

**Interfaces:**
- Produces:
  - `writeCharacter(ref, rand, opts?: {scale?: [number, number]; offset?: number; rotateDeg?: number}): TimedPoint[][]`. Defaults: scale in [0.6, 1.0], offset ±80, rotation ±5°. Proportion changes are ±10% per stroke length.
  - The mistake generators, each returning `{strokes: TimedPoint[][]; target: number; expect: MessageId}` or null when the mistake doesn't apply to the character:
    - `reverseStroke(ref, i, rand)`
    - `dropHook(ref, rand)`: the first hooked stroke
    - `shiftStart(ref, rand)`: 180 units
    - `shorten(ref, rand)`: 45%
    - `swapOrder(ref, rand)`: adjacent pair (Free mode)
    - `omitStroke(ref, rand)` (Free mode)
    - `extraStroke(ref, rand)` (Free mode)
    - `crossToTee(ref, rand)`: the first `cross` relation; slide the crossing stroke so its end sits on the other
    - `touchToGap(ref, rand)`: the first `touch` or `tee`; pull the strokes apart by 2.5 × the ink half-width; expected close, not wrong
  - `runBench(chars: string[], seed: number, opts: GradeOptions): BenchReport`, with `BenchReport = Record<Category, {n: number; hit: number}>`. "Hit" means:
    - for correct writing, no stroke is wrong;
    - for mistakes, the target stroke is wrong and one of its checks carries the expected id at `wrong`. It doesn't have to be the top message.
    - for `touchToGap`, the target stroke is not wrong and carries `shouldTouch` at `close`.
  - Fixture schema = `AttemptFile` with `expected` required. `test/fixtures.test.ts` loads every `fixtures/*.json`, replays it through `gradeGuidedStroke` or `gradeFree`, and asserts each stroke's severity, plus the message id when given.

- [ ] **Step 1: Write the failing test** `test/bench.test.ts`. Take the first 300 characters of `pool.json`, seed 42, strictness 0.5. Then:
  - correct Guided and correct Free: hit rate ≥ 0.97
  - each mistake category: hit rate ≥ 0.90
  - `touchToGap`: wrong rate exactly 0

  Print the report with `console.table`, including the `meanAligned` vs `frechet` comparison for `correct` and `shape`-related categories, both run.

  These targets are provisional, my call, and get revisited at the Task 11 checkpoint.

- [ ] **Step 2: Run** `npx vitest run test/bench.test.ts`. Expected: it runs. If a rate fails, look at the failing characters first (render them through the debug panel), then adjust thresholds or check logic. Record what changed and why in the commit message.

- [ ] **Step 3: Pick the default shape metric** by the bench: whichever gives the higher minimum hit rate across categories.

- [ ] **Step 4: Generate golden fixtures.** `scripts/make-fixtures.ts` writes one fixture per category for 打, 我 and 口 (seed 7). Then `npx vitest run test/fixtures.test.ts`, expecting PASS.

- [ ] **Step 5: Commit** `"bench: synthetic handwriting, golden fixtures"`.

---

### Task 11: Checkpoint with Martin, then tune

Not code. It needs Martin.

- [ ] **Step 1: Ask Martin** to write about 24 characters on the page: a mix from the pool, some deliberately wrong, in both modes. For each, he corrects the labels in the debug panel and presses Save attempt.
- [ ] **Step 2:** Move the saved files into `practice/fixtures/real/`. Run `npm test`. List every disagreement between the grader and Martin's labels.
- [ ] **Step 3:** Adjust thresholds or check logic until the real fixtures pass, without dropping the bench below its targets. Wherever the two conflict, ask Martin which feel he prefers.
- [ ] **Step 4: Commit** `"grader: tune defaults on real handwriting"`. Report the before and after bench tables and the remaining disagreements to Martin.
