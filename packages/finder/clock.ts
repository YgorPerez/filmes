// "12:34" for a playback position. Its own module so the home, which shows
// where she stopped, doesn't load the live remote with it (#2101).
export function clockText(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
