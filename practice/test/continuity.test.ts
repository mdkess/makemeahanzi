import { readFileSync } from 'node:fs';
import { isTap, joinedCheck, splitCheck } from '../src/grader/continuity';
import { gradeFree } from '../src/grader/free';
import { meanAligned, pointAt, polylineLength, resample } from '../src/grader/geometry';
import { gradeGuidedStroke, startGuided } from '../src/grader/guided';
import { prepareReference } from '../src/grader/reference';
import type { Point, Reference, TimedPoint } from '../src/grader/types';
import { gradeEveryStroke, replayAttempt, replayEvery } from '../src/bench/replay';
import { mulberry32 } from '../src/bench/rng';
import { joinStrokes, NATURAL_VARIATION, splitStroke, writeVaried } from '../src/bench/synth';
import { loadRaw, prefix, timed } from './helpers';

const refs = new Map<string, Reference>();
const ref = (ch: string) => {
  if (!refs.has(ch)) refs.set(ch, prepareReference(loadRaw(ch)));
  return refs.get(ch)!;
};
const exact = (r: Reference, i: number) => timed(resample(r.strokes[i]!.median, 40));

/** The rest of a median after the fraction `from`, by length. */
const suffix = (m: Point[], from: number): Point[] => resample(
  [pointAt(m, from), ...m.filter((_, k) => polylineLength(m.slice(0, k + 1)) > from * polylineLength(m))], 40);

/** 口 with its 横折 (stroke 2) written as two strokes, split at its corner. */
function splitKou(): TimedPoint[][] {
  const r = ref('口');
  const m = r.strokes[1]!.median;
  const c = r.strokes[1]!.corners[0]!;
  return [exact(r, 0), timed(prefix(m, c)), timed(suffix(m, c)), exact(r, 2)];
}

/** 二 in one movement: stroke 1, a straight return to the start of stroke 2, then stroke 2. */
function joinedEr(): TimedPoint[] {
  const r = ref('二');
  return timed(resample([...r.strokes[0]!.median, ...r.strokes[1]!.median], 80));
}

describe('isTap', () => {
  test('a stroke shorter than the tap length is a tap', () => {
    expect(isTap([])).toBe(true);
    expect(isTap([{ x: 10, y: 10 }])).toBe(true);
    expect(isTap([{ x: 10, y: 10 }, { x: 15, y: 10 }])).toBe(true);
    expect(isTap([{ x: 10, y: 10 }, { x: 30, y: 10 }])).toBe(false);
  });
});

describe('split strokes', () => {
  test('a 横折 written as 横 then 竖 is stopped: write it as one stroke', () => {
    const r = ref('口');
    let state = startGuided(r);
    state = gradeGuidedStroke(state, exact(r, 0), {}).state;
    const [, first] = splitKou();
    const res = gradeGuidedStroke(state, first!, {});
    expect(res.grade.severity).toBe('wrong');
    expect(res.grade.feedback).toMatchObject({ id: 'splitStroke', text: 'Write this as one stroke' });
    // The split explains the wrong kind: that failure is dropped.
    expect(res.grade.checks.some((c) => c.check === 'kind' && c.severity === 'wrong')).toBe(false);
    expect(res.state.current).toBe(1);
  });

  test('splitCheck fires only on a stroke of the wrong kind that fits the start of the reference', () => {
    const r = ref('口');
    const s = r.strokes[1]!;
    const piece = prefix(s.median, s.corners[0]!);
    expect(splitCheck(s, piece)).toMatchObject({ check: 'split', role: 'reader', severity: 'wrong' });
    expect(splitCheck(s, resample(s.median, 40))).toBeNull();
    // The same piece far from where the stroke starts is not a piece of it.
    expect(splitCheck(s, piece.map((p) => ({ x: p.x, y: p.y + 300 })))).toBeNull();
  });

  test('free: 口 written with stroke 2 in two pieces does not read, and says why', () => {
    const res = gradeFree(ref('口'), splitKou(), {});
    expect(res.reader.reads).toBe(false);
    expect(res.reader.issues.filter((f) => f.id === 'splitStroke')).toHaveLength(1);
    expect(res.grades[1]?.feedback?.id).toBe('splitStroke');
    expect(res.grades[2]?.feedback?.id).toBe('splitStroke');
    expect(res.split).toEqual([{ ref: 1, strokes: [1, 2] }]);
    expect(res.extra).toEqual([]);
    expect(res.missing).toEqual([]);
  });
});

describe('joined strokes', () => {
  test('二 written in one movement is stopped: these are two strokes', () => {
    const res = gradeGuidedStroke(startGuided(ref('二')), joinedEr(), {});
    expect(res.grade.severity).toBe('wrong');
    expect(res.grade.feedback?.id).toBe('joinedStrokes');
    expect(res.grade.feedback?.text).toContain('after stroke 1');
    expect(res.grade.checks.some((c) => c.check === 'wrongStroke')).toBe(false);
    expect(res.state.current).toBe(0);
  });

  test('joinedCheck needs both a much better fit and the extra length', () => {
    const r = ref('二');
    const u = joinedEr();
    expect(joinedCheck(r, 0, u)).toMatchObject({ check: 'joined', role: 'reader', severity: 'wrong' });
    expect(joinedCheck(r, 0, exact(r, 0))).toBeNull();
    expect(joinedCheck(r, 1, exact(r, 1))).toBeNull();
  });

  test('joinedCheck: a stroke that reaches a short next stroke is joined only when clearly longer', () => {
    const stroke = (index: number, median: Point[]) => ({
      index, median, length: polylineLength(median), endHook: null, hookOptional: false, corners: [],
    });
    // A 横 of 400 with a 40-unit stroke just after its end, in line with it.
    const r: Reference = {
      character: '?', outlines: [], relations: [],
      strokes: [stroke(0, [{ x: 100, y: 100 }, { x: 500, y: 100 }]), stroke(1, [{ x: 520, y: 100 }, { x: 560, y: 100 }])],
    };
    const line = (to: number) => resample([{ x: 100, y: 100 }, { x: to, y: 100 }], 40);
    // Through to the end of the short stroke: it fits both much better than the 横 alone...
    const both = [...r.strokes[0]!.median, ...r.strokes[1]!.median];
    expect(meanAligned(line(560), both)).toBeLessThan(0.6 * meanAligned(line(560), r.strokes[0]!.median));
    // ...but at 460 it is not 1.3 times the 横's length.
    expect(joinedCheck(r, 0, line(560))).toBeNull();
  });

  test('free: 二 in one movement does not read, and no stroke is missing', () => {
    const res = gradeFree(ref('二'), [joinedEr()], {});
    expect(res.reader.reads).toBe(false);
    expect(res.reader.issues.map((f) => f.id)).toContain('joinedStrokes');
    expect(res.reader.issues.find((f) => f.id === 'joinedStrokes')?.text).toContain('after stroke 1');
    expect(res.extra).toEqual([]);
    expect(res.missing).toEqual([]);
    expect(res.joined).toEqual([{ learner: 0, refs: [0, 1] }]);
  });
});

describe('taps', () => {
  const tap = (at: Point): TimedPoint[] => [{ ...at, t: 0 }, { x: at.x + 3, y: at.y + 4, t: 8 }];

  test('guided: a tap is ignored', () => {
    const r = ref('打');
    let state = startGuided(r);
    state = gradeGuidedStroke(state, exact(r, 0), {}).state;
    const res = gradeGuidedStroke(state, tap({ x: 500, y: 500 }), {});
    expect(res.ignored).toBe(true);
    expect(res.state).toBe(state);
    expect(res.state.current).toBe(1);
    expect(res.grade).toMatchObject({ severity: 'ok', checks: [], feedback: null });
    expect(res.showHint).toBe(false);
    expect(gradeGuidedStroke(state, exact(r, 1), {}).ignored).toBe(false);
  });

  test('free: a tap is ignored', () => {
    const r = ref('打');
    const strokes = r.strokes.map((_, i) => exact(r, i));
    strokes.splice(2, 0, tap({ x: 200, y: 800 }));
    const res = gradeFree(r, strokes, {});
    expect(res.reader.reads).toBe(true);
    expect(res.ignored).toEqual([2]);
    expect(res.grades[2]).toBeNull();
    expect(res.assignment).toEqual([0, 1, null, 2, 3, 4]);
    expect(res.extra).toEqual([]);
  });

  test('replays step over a tap', () => {
    const r = ref('打');
    const strokes = r.strokes.map((_, i) => exact(r, i));
    strokes.splice(2, 0, tap({ x: 200, y: 800 }));
    for (const mode of ['guided', 'free'] as const) {
      const res = replayAttempt(r, mode, strokes, 0.5);
      expect(res.character, mode).not.toBe('wrong');
      expect(res.strokes[2], mode).toMatchObject({ severity: 'ok', checks: [] });
    }
    const every = replayEvery(r, strokes, {});
    expect(every.grades).toHaveLength(6);
    expect(every.state.current).toBe(5);
  });
});

describe('synthetic mistakes', () => {
  const pool: string[] = JSON.parse(readFileSync('public/data/pool.json', 'utf8'));

  test('splitStroke writes a stroke with a corner as two strokes', () => {
    const r = ref('吕');
    const m = splitStroke(r, mulberry32(3))!;
    expect(m).toMatchObject({ target: 4, expect: 'splitStroke' });
    expect(m.strokes).toHaveLength(r.strokes.length + 1);
    // Only strokes after the frame is trusted: 日's 横折 is its second stroke.
    expect(splitStroke(ref('日'), mulberry32(3))).toBeNull();
    expect(splitStroke(ref('二'), mulberry32(3))).toBeNull();
  });

  test('joinStrokes writes two strokes as one', () => {
    const r = ref('二');
    const m = joinStrokes(r, mulberry32(3))!;
    expect(m).toMatchObject({ target: 0, expect: 'joinedStrokes' });
    expect(m.strokes).toHaveLength(1);
    expect(joinStrokes(ref('一'), mulberry32(3))).toBeNull();
  });

  test('guided mode stops most split and joined strokes with their own message', () => {
    const rate = (make: typeof splitStroke) => {
      let n = 0, hit = 0;
      pool.slice(0, 120).forEach((ch, c) => {
        const r = ref(ch);
        const m = make(r, mulberry32(7 + c));
        if (!m) return;
        n++;
        const g = gradeEveryStroke(r, m.strokes.slice(0, m.target + 1), {})[m.target]!;
        if (g.severity === 'wrong' && g.checks.some((x) => x.severity === 'wrong' && x.feedback?.id === m.expect)) hit++;
      });
      return hit / n;
    };
    expect(rate(splitStroke)).toBeGreaterThanOrEqual(0.9);
    expect(rate(joinStrokes)).toBeGreaterThanOrEqual(0.9);
  }, 120_000);

  test('natural variation is never called split or joined', () => {
    const found: string[] = [];
    for (const ch of pool.slice(0, 150)) {
      const r = ref(ch);
      const written = writeVaried(r, mulberry32(11), NATURAL_VARIATION);
      const guided = gradeEveryStroke(r, written, { strictness: 0.5 });
      guided.forEach((g, i) => {
        if (g.checks.some((c) => (c.check === 'split' || c.check === 'joined') && c.severity === 'wrong')) found.push(`guided ${ch} s${i + 1}`);
      });
      const free = gradeFree(r, written, { strictness: 0.5 });
      if (free.split.length || free.joined.length) found.push(`free ${ch}`);
    }
    expect(found).toEqual([]);
  }, 120_000);
});
