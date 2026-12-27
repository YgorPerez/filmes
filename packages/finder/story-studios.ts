// Studio logos of ours for the stories (#4524), of the site and of the app:
// one black, one white and one in colour, on nothing, as TMDB has them.
const drawn = (color: string, mark: string, words: string) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">${mark}<text x="106" y="66" font-family="sans-serif" font-size="46" font-weight="700" stroke="none" fill="${color}">${words}</text></svg>`,
  )

export const STUDIO_LOGOS = {
  dark: drawn(
    '#111111',
    '<path d="M14 42q18-20 36 0t36 0M14 62q18-20 36 0t36 0"/>',
    'MARÉ',
  ),
  light: drawn(
    '#ffffff',
    '<path d="M50 14 82 82 50 64 18 82ZM50 14v50"/>',
    'NORTE',
  ),
  color: drawn(
    '#d8232a',
    '<path d="M50 14Q54 46 86 50 54 54 50 86 46 54 14 50 46 46 50 14Z"/>',
    'Rubra',
  ),
  broken: 'data:image/png;base64,AAAA',
} as const
