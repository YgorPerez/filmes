import { CONTROLS_IDLE_MS } from '@filmes/finder/player-options'

type ControlsStore = {
  toggleControls: (visible: boolean) => void
  requestControlsLock: () => () => void
}

/** The listeners and the timer behind useFade; returns their cleanup. */
export function fadeControls(
  frame: HTMLElement,
  store: ControlsStore,
  setIdle: (idle: boolean) => void,
) {
  let release: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  // A finger that drags a bar keeps the controls, and brings back the faded
  // ones: it sends no tap until it is up (#3762).
  const dragging = () => frame.querySelector('[data-dragging]') !== null
  const hide = () => {
    clearTimeout(timer)
    if (!release) return
    if (dragging()) return wake()
    release()
    release = undefined
    store.toggleControls(false)
    setIdle(true)
  }
  const wake = () => {
    setIdle(false)
    if (!release) release = store.requestControlsLock()
    clearTimeout(timer)
    timer = setTimeout(hide, CONTROLS_IDLE_MS)
  }
  const point = (event: PointerEvent) => {
    if (event.pointerType !== 'touch' || dragging()) wake()
  }
  // A tap on a faded control only brings the controls back, as on a phone. The
  // seek bar and the volume's level are each one whole, not only their thumb.
  let swallow = false
  const tapped = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') return
    const control = (event.target as Element).closest(
      'button,[role=slider],[data-seek-bar],[data-volume-slider],dialog',
    )
    swallow = !release && Boolean(control?.closest('[data-idle]'))
    if (release && !control) hide()
    else wake()
  }
  const clicked = (event: MouseEvent) => {
    if (!swallow) return
    swallow = false
    event.preventDefault()
    event.stopPropagation()
  }
  const on = [
    ['pointermove', point],
    ['pointerdown', point],
    ['pointerup', tapped],
    ['keydown', wake],
  ] as const
  frame.addEventListener('click', clicked, true)
  for (const [name, listener] of on)
    frame.addEventListener(name, listener as EventListener)
  wake()
  return () => {
    for (const [name, listener] of on)
      frame.removeEventListener(name, listener as EventListener)
    frame.removeEventListener('click', clicked, true)
    clearTimeout(timer)
    release?.()
  }
}
