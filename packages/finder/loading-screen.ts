// What the loading screen says while a source starts (#3181): one short line
// under the bar. The Android player says the same words, checked against
// cut-game-golden.json.

export const LOADING_LINES = {
  searching: 'Procurando fonte',
  connecting: 'Conectando',
  preparing: 'Preparando vídeo',
} as const

/** The current step stays visible. Once the first frame replaces the loader,
 * the wait is for motion and sound together (#4333). */
export function delayedStart(step?: string) {
  return step
    ? `Ainda tentando · ${step}`
    : 'Ainda tentando iniciar o áudio e o vídeo…'
}

/** The status as the screen says it: the share of the first seconds that
 * arrived ("Carregando 42%") is the bar's to show. */
export function loadingLine(status: string) {
  return status.replace(/Carregando(?: \d+%)?/, LOADING_LINES.preparing)
}

/** Which of the bar's three phases the status is in. */
export function loadingPhase(status: string) {
  if (status.includes(LOADING_LINES.searching)) return 0
  return status.includes(LOADING_LINES.connecting) ? 1 : 2
}
