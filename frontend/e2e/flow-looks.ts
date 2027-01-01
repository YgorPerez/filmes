// What the timings of `flow-baselines.e2e.ts` see at each frame, one reader
// per flow. Each runs in the page (`frame-probe.ts`): it sees only what it is
// given.

/** Reprodução and Ajustes (#4443): the switches named in `names`. */
export const settingsLook = (names: readonly string[]) => {
  const visible = (one: Element) => one.checkVisibility()
  return () => {
    const labels = [...document.querySelectorAll('main label')]
    const boxes = names.map((name) =>
      labels
        .find((label) => label.textContent?.includes(name))
        ?.querySelector('[data-slot=checkbox]'),
    )
    const checked = boxes.map((box) => box?.getAttribute('aria-checked'))
    const drawn = boxes.map((box) =>
      box ? getComputedStyle(box).backgroundColor : '',
    )
    const status =
      [...document.querySelectorAll('main form [role=status]')]
        .map(({ textContent }) => textContent)
        .find((text) => /^(?:Salvando|Preferências salvas)/u.test(text)) ?? ''
    return {
      page:
        [...document.querySelectorAll('h1')].find(visible)?.textContent ?? '',
      busy: document.querySelector('main[aria-busy=true]') !== null,
      whole: checked.every(
        (value, i) =>
          (value === 'true' || value === 'false') &&
          boxes[i]?.checkVisibility({
            opacityProperty: true,
            visibilityProperty: true,
          }),
      ),
      on: checked.map((value) => value === 'true'),
      drawn,
      quality:
        document.querySelector<HTMLSelectElement>('select[name=qualidade]')
          ?.value ?? '',
      status,
      moving: drawn.join(),
    }
  }
}
export type SettingsLook = ReturnType<ReturnType<typeof settingsLook>>

/** The player (#4446). */
export const playerLook = () => {
  const seconds = (text: string | null | undefined) =>
    (text ?? '')
      .split(':')
      .reduce((sum, part) => sum * 60 + Number(part.replace(/\D/gu, '')), 0)
  /** What the button of the film offers: to play it or to pause it. */
  const offerIn = (controls: Element) =>
    [...controls.querySelectorAll<HTMLElement>('button[aria-label]')]
      .find(
        (one) =>
          /^(?:Reproduzir|Pausar)/u.test(one.ariaLabel ?? '') &&
          one.getClientRects().length > 0,
      )
      ?.ariaLabel?.split(' ')[0] ?? ''
  /** How far the thumb is on the bar, from 0 to 1. */
  const barIn = (controls: Element) => {
    const thumb = controls.querySelector('[role=slider][aria-label=Buscar]')
    const track = thumb?.parentElement?.getBoundingClientRect()
    const at = thumb?.getBoundingClientRect()
    return track && at ? (at.x + at.width / 2 - track.x) / track.width : 0
  }
  const controlsNow = () => {
    const controls = document.querySelector('[data-controls-content]')
    if (!controls) return { opacity: 0, says: '', clock: 0, bar: 0 }
    const clock = controls.querySelector(
      '[data-controls-bottom] time, .tabular-nums',
    )
    return {
      opacity: Number(getComputedStyle(controls).opacity),
      says: offerIn(controls),
      clock: seconds(clock?.textContent),
      bar: barIn(controls),
    }
  }
  const filmNow = () => {
    const video = document.querySelector<HTMLVideoElement>(
      '[data-player] video',
    )
    if (!video) return { paused: true, seeking: false, time: 0, data: 0 }
    const { paused, seeking, currentTime, readyState } = video
    return { paused, seeking, time: currentTime, data: readyState }
  }
  return () => {
    const controls = controlsNow()
    const spinner = document.querySelector('[data-player] svg.text-brand')
    return {
      open: document.querySelector('[data-player]') !== null,
      ...controls,
      ...filmNow(),
      waiting: spinner?.checkVisibility() ?? false,
      moving: `${controls.opacity}`,
    }
  }
}
export type PlayerLook = ReturnType<ReturnType<typeof playerLook>>

/** The faces, Você and what it opens (#4449). */
export const profileLook = () => {
  const firstVisible = (selector: string) =>
    [...document.querySelectorAll<HTMLElement>(selector)].find((one) =>
      one.checkVisibility(),
    )
  /** The name each place says is watching. */
  const namesShown = () => {
    const bar = firstVisible('button[aria-label^="Perfil"]')?.ariaLabel ?? ''
    const inBar = /^Perfil de (.+), trocar perfil$/u.exec(bar)?.[1]
    const inPage = firstVisible('main button[aria-current=true]')
    const name = inPage?.querySelector(':scope > span:not([aria-hidden])')
    return [
      ...(inBar ? [inBar] : []),
      ...(inPage ? [name?.firstChild?.textContent ?? ''] : []),
    ]
  }
  /** The tab she goes to, or the one she is on. */
  const tabNow = () =>
    (
      firstVisible('nav a[data-tab][data-going]') ??
      firstVisible('nav a[data-tab][aria-current=page]')
    )?.dataset.tab ?? ''
  let release = 0
  let transition = 0
  const released = (event: Event) => {
    release = performance.timeOrigin + event.timeStamp
  }
  addEventListener('pointerup', released, true)
  addEventListener('keyup', released, true)
  addEventListener(
    'transitionstart',
    (event) => {
      if (
        event.propertyName === 'opacity' &&
        event.target instanceof Element &&
        event.target.matches('[data-slot=popover-content]')
      )
        transition = performance.timeOrigin + event.timeStamp
    },
    true,
  )
  const menuNow = () => {
    const dialog = [...document.querySelectorAll('[role=dialog]')].find((one) =>
      one.checkVisibility({ opacityProperty: true }),
    )
    if (!dialog) return { menu: false, opacity: 0, moving: '0 ' }
    const top = Math.round(dialog.getBoundingClientRect().top)
    const opacity = Number(getComputedStyle(dialog).opacity)
    return { menu: true, opacity, moving: `${top} ${opacity}` }
  }
  return () => {
    const picked = document.querySelector('li button[aria-busy=true]')
    return {
      who: document.documentElement.dataset.profile ?? '',
      shown: namesShown(),
      ...menuNow(),
      release,
      transition,
      faces: document.querySelectorAll('[role=dialog] li button').length,
      picked: picked !== null && getComputedStyle(picked).opacity !== '1',
      tab: tabNow(),
      path: location.pathname,
      page: firstVisible('h1')?.textContent ?? '',
      busy:
        document.querySelector(
          'main[aria-busy=true], main [aria-busy=true]:not(button), [data-hero-skeleton]',
        ) !== null,
    }
  }
}
export type ProfileLook = ReturnType<ReturnType<typeof profileLook>>

/** The deck of a Presente's link (#4452). */
export const voteLook = (posters?: string[]) => {
  const title = (one: Element | null | undefined) =>
    one?.querySelector('h2')?.textContent ?? ''
  /** Which of how many titles she is on. */
  const placeIn = (deck: Element | null) => {
    const said = /Título (\d+) de (\d+)/u.exec(deck?.textContent ?? '')
    return { place: Number(said?.[1] ?? 0), total: Number(said?.[2] ?? 0) }
  }
  /** Whether the card's own picture is in place. */
  const isWhole = (card: Element | null | undefined, place: number) => {
    const picture = card?.querySelector('img')
    if (
      posters &&
      !picture?.currentSrc.endsWith('/' + posters[place - 1] + '.jpg')
    )
      return false
    return !picture || (picture.complete && picture.naturalWidth > 0)
  }
  return () => {
    const deck = document.querySelector('dialog[open]')
    const card = deck?.querySelector('article:not([aria-hidden])')
    const behind = deck?.querySelector('article[aria-hidden]')
    const transform = card ? getComputedStyle(card).transform : 'none'
    const position = placeIn(deck)
    return {
      ...position,
      title: title(card),
      behind: title(behind),
      /** The question about a title she saw. */
      question: card ? '' : title(deck),
      whole: isWhole(card, position.place),
      transform,
      moving: `${transform} ${behind ? getComputedStyle(behind).transform : ''}`,
    }
  }
}
export type VoteLook = ReturnType<ReturnType<typeof voteLook>>
