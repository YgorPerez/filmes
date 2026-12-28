import { strict as assert } from 'node:assert'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { test } from 'node:test'
import { compileFunction } from 'node:vm'
import { barClock, reached, seekDrag, type SeekDrag } from './seek-drag.ts'

// The examples of every bar (#3762, #3942): the Kotlin test of the app's own
// player reads them too (#3943).
const golden = JSON.parse(
  readFileSync(new URL('./seek-drag-golden.json', import.meta.url), 'utf8'),
) as {
  clocks: { ms: number; text: string }[]
  // The thumb waits for more than a click, follows the finger or goes second
  // by second, comes back to the mark (with a buzz) or is held there.
  precise: {
    name: string
    // How long a second of the film is on the bar, where the finger goes up.
    second?: number
    steps: {
      distance: number
      moved: number
      up?: number
      // Where it is not the distance: past an end of the bar.
      along?: number
      thumb: 'click' | 'follows' | 'back' | 'held' | 'slow'
      // From the mark to where she goes, second by second.
      seconds?: number
    }[]
  }[]
}

for (const { ms, text } of golden.clocks)
  void test(`at ${ms} the bar says ${text}`, () => {
    assert.equal(barClock(ms), text)
  })

function thumb({ dragging, near, back, slow }: SeekDrag) {
  if (!dragging) return 'click'
  if (near) return back ? 'back' : 'held'
  return slow ? 'slow' : 'follows'
}

for (const { name, second, steps } of golden.precise)
  void test('the drag: ' + name, () => {
    let drag: SeekDrag | undefined
    const seen = steps.map(({ distance, moved, up = 0, along = distance }) => {
      drag = seekDrag(
        distance,
        moved,
        drag,
        second ? { up, along, second } : undefined,
      )
      return [thumb(drag), drag.slow?.seconds]
    })
    assert.deepEqual(
      seen,
      steps.map((step) => [step.thumb, step.seconds]),
    )
  })

void test('the thumb waits where she let go until the TV reports that place', () => {
  const asked = { to: 3_150_000, from: 1_520_000 }
  // A report from before the TV went there.
  assert.equal(reached(asked, 1_520_000), false)
  assert.equal(reached(asked, 1_520_500), false)
  assert.equal(reached(asked, 3_150_000), true)
  // A frame before it, or after playing on for a moment.
  assert.equal(reached(asked, 3_149_200), true)
  assert.equal(reached(asked, 3_152_400), true)
  // A step back whose old place is near the new one.
  assert.equal(reached({ to: 60_000, from: 63_000 }, 63_000), false)
})

/** The remote's bar as the phone runs it: compiled as Metro compiles it, on
 * React Native's own files for Android, over a native side that only
 * `buzzes` and, in the app's own module, `tick`s. Its views are plain tags. */
function phoneBar(buzzes: number[], tick: () => void) {
  const native: Record<string, object> = {
    Vibration: { vibrate: (length: number) => void buzzes.push(length) },
    PlatformConstants: { getConstants: () => ({ uiMode: 'normal' }) },
  }
  Object.assign(globalThis, {
    __DEV__: false,
    nativeModuleProxy: native,
    __turboModuleProxy: (name: string) => native[name],
  })
  const here = createRequire(import.meta.url)
  const { transformSync } = here('@babel/core') as {
    transformSync: (code: string, options: object) => { code: string }
  }
  let handlers: Record<string, (event: object) => unknown> = {}
  const View = (props: { onResponderMove?: unknown; children?: unknown }) => {
    if (props.onResponderMove) handlers = props as typeof handlers
    return props.children
  }
  const loaded = new Map<string, { exports: object }>()
  const load = (file: string): object => {
    const known = loaded.get(file)
    if (known) return known.exports
    const module = { exports: {} }
    loaded.set(file, module)
    const { code } = transformSync(readFileSync(file, 'utf8'), {
      filename: file,
      babelrc: false,
      configFile: false,
      presets: [here.resolve('babel-preset-expo')],
      caller: { name: 'metro', platform: 'android', isDev: false },
    })
    const from = createRequire(file)
    const need = (name: string): unknown => {
      if (name === './ui/text') return { Text: View }
      if (name === './device') return { FinderDevice: { tick } }
      if (name === 'react-native')
        return Object.create(load(here.resolve(name)), {
          View: { value: View },
        })
      if (!name.startsWith('.')) return from(name)
      const path = `${dirname(file)}/${name}`
      const found = ['.android.js', '.js', '.ts', '.tsx']
        .map((end) => path + end)
        .find((each) => existsSync(each))
      assert.ok(found, name)
      return load(found)
    }
    const run = compileFunction(code, ['require', 'module', 'exports'], {
      filename: file,
    }) as (...given: unknown[]) => void
    run(need, module, module.exports)
    return module.exports
  }
  const { RemoteBar } = load(`${import.meta.dirname}/remote-bar.tsx`) as {
    RemoteBar: unknown
  }
  const { createElement } = here('react') as {
    createElement: (type: unknown, props: object) => object
  }
  const { renderToString } = here('react-dom/server') as {
    renderToString: (element: object) => string
  }
  return (film: object) => {
    renderToString(createElement(RemoteBar, film))
    return (name: string, nativeEvent: object) =>
      handlers[name]?.({ nativeEvent })
  }
}

// The app has no VIBRATE permission: Android refuses React Native's call, and
// takes the touch feedback of its own module (#3769).
void test("the thumb back at the mark of the TV's remote ticks once with no buzz, and the drag goes on", () => {
  const buzzes: number[] = []
  const seeks: number[] = []
  let ticks = 0
  const send = phoneBar(
    buzzes,
    () => (ticks += 1),
  )({
    position: 50_000,
    duration: 100_000,
    seek: (to: number) => seeks.push(to),
  })
  const finger = (x: number) => ({ locationX: x, pageX: x, pageY: 0 })
  send('onLayout', { layout: { width: 100 } })
  send('onResponderGrant', finger(50))
  send('onResponderMove', finger(80))
  send('onResponderMove', finger(52))
  send('onResponderMove', finger(90))
  send('onResponderRelease', finger(90))
  assert.deepEqual(buzzes, [])
  assert.equal(ticks, 1)
  assert.deepEqual(seeks, [90_000])
})

/** The remote's bar over a film of two hours, 360 wide, at half an hour. */
function twoHours() {
  const seeks: number[] = []
  let ticks = 0
  const send = phoneBar(
    [],
    () => (ticks += 1),
  )({
    position: 1_800_000,
    duration: 7_200_000,
    seek: (to: number) => seeks.push(to),
  })
  const finger = (name: string, x: number, up = 0) =>
    send(name, { locationX: x, pageX: x, pageY: 500 - up })
  send('onLayout', { layout: { width: 360 } })
  return { seeks, ticks: () => ticks, finger }
}

void test("the finger over the TV's remote bar goes second by second", () => {
  const { seeks, ticks, finger } = twoHours()
  finger('onResponderGrant', 90)
  finger('onResponderMove', 90, 40)
  finger('onResponderMove', 102, 40)
  finger('onResponderRelease', 102, 40)
  assert.deepEqual(seeks, [1_803_000])
  // Back at the very place: a tick, and letting go stays.
  finger('onResponderGrant', 90)
  finger('onResponderMove', 90, 40)
  finger('onResponderMove', 98, 40)
  finger('onResponderMove', 90, 40)
  finger('onResponderRelease', 90, 40)
  assert.equal(ticks(), 1)
  assert.equal(seeks.length, 1)
})

// The page's ScrollView takes a finger that goes up, unless the bar's answer
// to the grant is `true`.
void test("the finger going up from the TV's remote bar does not scroll the page", () => {
  assert.equal(twoHours().finger('onResponderGrant', 90), true)
})
