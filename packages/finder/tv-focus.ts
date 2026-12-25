// Which of the app's own moves of the focus a client takes (#2885). Android
// answers `hasTVPreferredFocus` and `requestTVFocus` on a phone too, drawing
// the ring over what nobody chose and scrolling the page to it. So only the
// TV, whose remote needs a place to start from, takes them; on the phone the
// focus is the finger's or the keyboard's.

/** Whether a piece asks for the focus as it opens: `undefined`, not false,
 * where nothing is asked, so the native view is never told. */
export function startsFocus(tv: boolean, preferred?: boolean | null) {
  return (tv && preferred) || undefined
}

/** Puts the remote back on `node`, the piece she left. */
export function landFocus(
  tv: boolean,
  node: { requestTVFocus(): void } | null | undefined,
) {
  if (tv) node?.requestTVFocus()
}

/** What she did last among a series' episodes, which says where the remote
 * stands: she just opened the page, asked for an episode, whose card then had
 * the focus (`landed`), or chose a season or a range of one. */
export type EpisodesStep = 'opened' | 'episode' | 'landed' | 'season' | 'range'

/** The one piece that asks for the focus at that step: after a range, its
 * first card (#3475). After a season it is
 * none of these: the season's button takes it back by itself, and the page
 * stays where it was. Nor once the card had it: a list draws the card anew when
 * she comes back near it, and it would take the remote from where she is
 * (#3473). */
export function episodesFocus(step: EpisodesStep, play: boolean) {
  return {
    play: step === 'opened' && play,
    choose: step === 'opened' && !play,
    episode: step === 'episode',
    first: step === 'range',
  }
}
