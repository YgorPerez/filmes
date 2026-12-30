import type { Source } from '@filmes/finder/web-player'

// This is a scope check, not evidence of spoken language. The host supplies
// only the digest-pinned synthetic tone, never a URL from the page.
export function matchesFixture(
  source: Pick<
    Source,
    'fileId' | 'url' | 'originalAudio' | 'sourceDetails' | 'next'
  >,
  profile: string | undefined,
  fixed?: number,
) {
  return (
    profile === 'pilot' &&
    source.url === 'https://pilot.invalid/fixture.webm' &&
    source.fileId === 'fixture' &&
    source.originalAudio?.length === 1 &&
    source.originalAudio[0] === 'pt-BR' &&
    source.sourceDetails?.find((item) => item.next === source.next)
      ?.resolution === 180 &&
    (fixed === undefined || fixed === 180)
  )
}

export type Action = 'play' | 'position' | 'pause' | 'seek' | 'resume' | 'stop'

export function control(port: {
  paired: () => boolean
  command: (action: Action) => Promise<number>
  release: () => Promise<void>
  web: (position: number) => Promise<void>
}) {
  let position = 0
  let cancelled = false
  let closing: Promise<void> | undefined
  async function fallback(error: unknown) {
    console.warn(
      'Motor unavailable',
      error instanceof Error ? error.name : 'unknown',
    )
    if (closing) return
    closing = port.release()
    await closing
    if (!cancelled && port.paired()) await port.web(position)
  }
  return async (action: Action) => {
    if (action === 'stop' || !port.paired()) {
      cancelled = true
      closing ??= port.release()
      await closing
      return
    }
    if (closing) return
    try {
      const next = await port.command(action)
      if (closing) return
      if (!port.paired()) {
        closing = port.release()
        await closing
        return
      }
      position = next
      return position
    } catch (error) {
      await fallback(error)
      return
    }
  }
}

export function pilotModes(args: readonly string[]) {
  if (
    args.includes('--capture') &&
    (!args.includes('--window') ||
      args.includes('--compare') ||
      args.includes('--resources') ||
      args.includes('--fallback-only'))
  )
    throw new Error('capture requires one visible Stop trial')
  const fallback = ['absent', 'download', 'pending', 'revoke'] as const
  if (args.includes('--fallback-only')) return fallback
  if (args.includes('--compare') || args.includes('--resources'))
    return ['absent', 'stop'] as const
  if (args.includes('--window')) return ['stop'] as const
  return ['html', 'stop', 'crash', 'html', ...fallback] as const
}
