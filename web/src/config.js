// Values you may want to change. All lengths are in centimetres.
export const CONFIG = {
  // Centre height of a hang above the floor. Galleries use 145 to 152 cm.
  eyeLevelCm: 145,
  // Default gap between frames in generated layouts and gap snapping.
  gapCm: 6,
  // Snapping distance on screen, in CSS pixels (converted to cm at the current zoom).
  snapPx: 9,
  // Arrow-key nudge, and with Shift held.
  nudgeCm: 0.5,
  nudgeBigCm: 5,
  // Photos are shrunk to this long side before upload (keeps uploads small on phones).
  photoMaxPx: 2400,
  // Straightened frame images, long side.
  frameImageMaxPx: 1000,
  // Straightened wall image, long side.
  wallImageMaxPx: 2600,
  jpegQuality: 0.86,
  // Autosave delay after the last change.
  saveDelayMs: 700,
  // When a proxy answers instead of the server (e.g. Sablier while the container
  // starts), retry this many times, this far apart: 20 x 3 s = up to a minute.
  wakeRetries: 20,
  wakeRetryMs: 3000,
  // Reference objects offered when calibrating a wall with a known object.
  references: [
    { id: 'a4', label: 'A4 sheet (portrait)', w: 21, h: 29.7 },
    { id: 'a4l', label: 'A4 sheet (landscape)', w: 29.7, h: 21 },
    { id: 'letter', label: 'US Letter (portrait)', w: 21.59, h: 27.94 },
    { id: 'custom', label: 'Something else I measured', w: 0, h: 0 },
  ],
  // Real-world colours for things without a photo. They stay the same in dark mode,
  // because a wall and a mat are not part of the app's theme.
  paint: { wall: '#ebe5da', mat: '#f6f2ea', label: '#6b6357', guide: '#2f5a4c' },
  // Plain wall used when there is no photo.
  blankWall: { widthCm: 300, heightCm: 260 },
  // Stair rise per run for the staircase layout (a typical stair: 17 cm rise, 28 cm run).
  stairRise: 17,
  stairRun: 28,
};
