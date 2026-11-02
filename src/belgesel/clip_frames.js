// Current decoded frame of every clip sub-visual, keyed by its props object: { canvas, have, ... }.
// `canvas` is W x H, already scaled to cover the frame, cropped and graded; `have` = a frame was drawn into it.
// Filled by the platform's decoder before a frame is drawn (Bun render: clip_node.js prepareClip; browser editor: its
// video pool); read by essay_shots.js clip().
export const clipFrames = new WeakMap();
