// Which Faixa de episódios is before her as she scrolls a long Temporada
// (#3475), as the site's `season-reading.ts`: the page's scroll says the row
// under its top, and only the button that shows the range hears it, not the
// page around it.
export function seasonReading() {
  let row: string | undefined
  let tall = 0
  const heard = new Set<() => void>()
  return {
    /** The Episódio under what covers the page's top. */
    now: () => row,
    read: (key: string | undefined) => {
      if (key === row) return
      row = key
      for (const hear of heard) hear()
    },
    watch: (hear: () => void) => {
      heard.add(hear)
      return () => {
        heard.delete(hear)
      }
    },
    /** How tall the buttons are, for the page that keeps them at its top. */
    tall: () => tall,
    laidOut: (height: number) => {
      // None while another tab is open: they come back as tall as they were.
      if (height > 0) tall = height
    },
  }
}

export type SeasonReading = ReturnType<typeof seasonReading>
