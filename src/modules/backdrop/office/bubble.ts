/** Speech bubble for "!": white with a 1 px outline, red mark. Slots: o outline, w fill, r mark. */
export const BUBBLE_ROWS: readonly string[] = [
  ".ooooo.",
  "owwwwwo",
  "owwrwwo",
  "owwrwwo",
  "owwwwwo",
  "owwrwwo",
  ".ooooo.",
];

/** Paper held in hand while walking (slots p paper, q edge). */
export const PAPER_HELD_ROWS: readonly string[] = ["pqp", "ppp"];

/** Paddle held up (backswing): handle at the bottom-left. Slots o outline, r rubber, k handle. */
export const PADDLE_UP_ROWS: readonly string[] = [
  "..ooo.",
  ".orrro",
  "orrrro",
  "orrrro",
  ".orro.",
  "..ko..",
  "..ko..",
];

/** Paddle swung forward (follow-through): lies roughly flat, handle on the left. */
export const PADDLE_FWD_ROWS: readonly string[] = [
  "...ooo..",
  "okkorrro",
  "okkorrro",
  "...orro.",
  "....oo..",
];
