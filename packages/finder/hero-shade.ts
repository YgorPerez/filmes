// The dark on the left of a wide hero (#2943, #2947), the same on the site and
// the TV. A flat half and a straight ramp after it drew a line down the middle
// of a light picture, so it thins out a little at a time: the words end at its
// half, where it still covers three quarters of the picture.

/** How much of the room covers the picture, at each percent of the width. */
export const HERO_SHADE = [
  [0.92, 0],
  [0.9, 25],
  [0.85, 38],
  [0.75, 50],
  [0.58, 62],
  [0.36, 74],
  [0.14, 87],
  [0, 100],
] as const

/** The gradient, with `room` the room's colour at a given opacity. */
export const heroShade = (room: (alpha: number) => string) =>
  `linear-gradient(to right, ${HERO_SHADE.map(([alpha, at]) => `${room(alpha)} ${at}%`).join(', ')})`
