// Public grader API.
export * from './types';
export { prepareReference } from './reference';
export { gradeStroke } from './checks';
export { READER, STROKE_NAMES, kindCheck } from './reader';
export { checkRelations } from './relationCheck';
export { isTap, splitCheck, joinedCheck } from './continuity';
export { startGuided, gradeGuidedStroke, hintPath, INK_HALF_WIDTH, type GuidedState, type GuidedResult } from './guided';
export { characterNotes, endNotes, MAX_END_NOTES } from './notes';
export { fitFrame, toRef, toUser, mapStroke, IDENTITY, uniformFrame, frameScale } from './frame';
export { thresholds, DEFAULT_STRICTNESS } from './strictness';
export { text, PRIORITY } from './messages';
export { gradeFree, type FreeResult } from './free';
