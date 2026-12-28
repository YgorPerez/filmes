export type ThemePreference = 'light' | 'dark' | 'system'

/** The catalog, playback and the Casa's way in (`/perfis`: the login, who
 * watches, a PIN) keep the room dark, so picking a person never flashes.
 * All other surfaces, the settings among them, follow the current Pessoa,
 * falling back to the host's live color scheme. */
export function viewerTheme(viewing: boolean, preference?: ThemePreference) {
  if (viewing) return 'dark'
  return preference === 'system' ? undefined : preference
}

/** A loading page takes the palette of its destination. The player itself
 * uses the dark Android resources even when launched from Downloads. */
export function viewingScreen(
  television: boolean,
  screen: { kind: string; shape?: string },
) {
  return (
    television ||
    screen.kind === 'shelf' ||
    screen.kind === 'facet' ||
    screen.kind === 'name' ||
    (screen.kind === 'start' &&
      ['home', 'grid', 'film'].includes(screen.shape ?? ''))
  )
}

export function viewingPath(path: string) {
  return (
    path === '/' ||
    /^\/(explorar|buscar|galeria|lancamentos|prateleiras|filme|serie|nome)(?:\/|$)/.test(
      path,
    )
  )
}
