/** A batch counts only new history, including holes before the next episode. */
export function episodeCounts(
  seasons: readonly { episodes: readonly { episode: string }[] }[],
  watched: ReadonlySet<string>,
) {
  const counts = new Map<string, number>()
  let count = 0
  for (const season of seasons)
    for (const { episode } of season.episodes)
      if (!watched.has(episode)) counts.set(episode, ++count)
  return counts
}

export const confirmEpisodes = (name: string, count: number) =>
  'Marcar ' + count + ' episódios como vistos por ' + name + '?'

export type Receipt = { token: string; episode: string }
export type Change = { episode: string; undo?: string; requestId: string }

/** Once acknowledged, a write must never be retried to repair a failed read. */
export async function saveEpisodes(
  action: Change,
  write: (action: Change) => Promise<string | null>,
  refresh: () => Promise<void>,
) {
  let token
  try {
    token = await write(action)
  } catch {
    return { failed: 'write', action } as const
  }
  const receipt = token ? { token, episode: action.episode } : undefined
  try {
    await refresh()
    return { receipt, failed: false } as const
  } catch {
    return { receipt, failed: 'refresh' } as const
  }
}
