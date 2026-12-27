// Studio logos of ours for the stories (#4524), of the site and of the app:
// one black, one white and one in colour, on nothing, as TMDB has them.
const drawn = (color: string, mark: string, words: string) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100" fill="none" stroke="${color}" stroke-width="7">${mark}<text x="106" y="66" font-family="sans-serif" font-size="46" font-weight="700" stroke="none" fill="${color}">${words}</text></svg>`,
  )

export const STUDIO_LOGOS = {
  dark: drawn('#111111', '<path d="M10 72q20-44 40 0t40 0"/>', 'MARÉ'),
  light: drawn('#ffffff', '<path d="M50 14 90 86H10Z"/>', 'NORTE'),
  color: drawn('#d8232a', '<circle cx="50" cy="50" r="34"/>', 'Rubra'),
  broken: 'data:image/png;base64,AAAA',
} as const
