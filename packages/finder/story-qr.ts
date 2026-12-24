/** A drawn stand-in for a QR the TV makes natively: the story has no
 * encoder. */
const cells = Array.from({ length: 81 }, (_, i) =>
  (i * 7 + (i % 5)) % 3 === 0 || i % 9 === 0 || i < 9
    ? `<rect x="${(i % 9) * 10}" y="${Math.floor(i / 9) * 10}" width="10" height="10"/>`
    : '',
).join('')
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 110 110"><rect x="-10" y="-10" width="110" height="110" fill="#fff"/>${cells}</svg>`
export const QR = 'data:image/svg+xml;base64,' + btoa(svg)
