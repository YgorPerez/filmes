export type Action = 'play' | 'position' | 'pause' | 'seek' | 'resume' | 'stop'

export function control(port: {
  command: (action: Action) => Promise<number>
  release: () => Promise<void>
  web: (position: number) => Promise<void>
}) {
  let position = 0
  let cancelled = false
  let closing: Promise<void> | undefined
  return async (action: Action) => {
    if (action === 'stop') {
      cancelled = true
      closing ??= port.release()
      await closing
      return
    }
    if (closing) return
    try {
      const next = await port.command(action)
      if (closing) return
      position = next
      return position
    } catch (error) {
      console.warn(
        'Motor unavailable',
        error instanceof Error ? error.name : 'unknown',
      )
      if (closing) return
      closing = port.release()
      await closing
      if (!cancelled) await port.web(position)
      return
    }
  }
}
