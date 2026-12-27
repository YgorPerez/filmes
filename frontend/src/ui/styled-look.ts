// The Aparência da legenda over an ASS subtitle that JASSUB draws (#3944).

import type JASSUB from 'jassub'
import {
  assStyle,
  type SubtitleAppearance,
} from '@filmes/finder/subtitle-appearance'
import { redraw } from './drawn-picture/drawn-cues'
import { drawingOf } from './drawn-picture/drawing'

/** The height libass gives the units of a style that comes from no script. */
const STYLE_HEIGHT = 288
/** What JASSUB scales an overriding style by. */
const OVERRIDE_SCALE = 0.3
/** A style of libass whose lines stand at the bottom: 1 to 3. */
const LAST_AT_BOTTOM = 3
/** libass keeps these lines where the file put them. */
const PLACED = /\\(?:pos|move)\b/u

const scripts = new WeakMap<JASSUB, ReturnType<typeof readScript>>()

/** What the file says before any look: its styles, and the one that most of its
 * dialogue is in. The first style is libass's own, not the file's. */
async function readScript(renderer: JASSUB, text: string) {
  await renderer.ready
  const styles = await renderer.renderer.getStyles()
  const used = styles.map(() => 0)
  for (const event of await renderer.renderer.getEvents())
    if (event.Style !== undefined && !PLACED.test(event.Text ?? ''))
      used[event.Style]!++
  return {
    styles,
    main: styles[used.indexOf(Math.max(...used))],
    height: Number(/^PlayResY:\s*(\d+)/imu.exec(text)?.[1]) || STYLE_HEIGHT,
    scaledEdges: /^ScaledBorderAndShadow:\s*yes/imu.test(text),
  }
}

/** Draws the dialogue of `text`, the file `renderer` has, in `appearance`, at
 * once even while the film is paused. A placed sign keeps its own look. */
export async function restyle(
  renderer: JASSUB,
  video: HTMLVideoElement,
  text: string,
  appearance: SubtitleAppearance,
) {
  try {
    const known = scripts.get(renderer) ?? readScript(renderer, text)
    scripts.set(renderer, known)
    const { styles, main, height, scaledEdges } = await known
    if (!main) return
    const look = assStyle(appearance, main, height)
    const units = STYLE_HEIGHT / height / OVERRIDE_SCALE
    // Edges the script leaves unscaled are in pixels of the film's own picture.
    const edges =
      scaledEdges || drawingOf(video) || !video.videoHeight
        ? units
        : (units * video.videoHeight) / height
    await renderer.renderer.styleOverride({
      ...look,
      FontSize: look.FontSize * units,
      Outline: look.Outline * edges,
      Shadow: look.Shadow * edges,
    })
    // The override leaves the margins to the file: its styles take the height.
    await Promise.all(
      styles.map((style, at) => {
        if (style.Alignment > LAST_AT_BOTTOM) return undefined
        const atFile = appearance.subtitlePosition === 'bottom'
        const MarginV = atFile ? style.MarginV : look.MarginV
        return renderer.renderer.setStyle({ ...style, MarginV }, at)
      }),
    )
    await redraw(renderer, video)
  } catch {
    // A renderer gone or failing keeps the file's look: the film plays on.
  }
}
