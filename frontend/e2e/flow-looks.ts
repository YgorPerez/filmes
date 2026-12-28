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
      on: boxes.map((box) => box?.getAttribute('aria-checked') === 'true'),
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
  return () => {
    const video = document.querySelector<HTMLVideoElement>(
      '[data-player] video',
    )
    const controls = document.querySelector('[data-controls-content]')
    const button = [
      ...(controls?.querySelectorAll<HTMLElement>('button[aria-label]') ?? []),
    ].find(
      (one) =>
        /^(?:Reproduzir|Pausar)/u.test(one.ariaLabel ?? '') &&
        one.getClientRects().length > 0,
    )
    const thumb = controls?.querySelector('[role=slider][aria-label=Buscar]')
    const track = thumb?.parentElement?.getBoundingClientRect()
    const at = thumb?.getBoundingClientRect()
    const opacity = controls ? Number(getComputedStyle(controls).opacity) : 0
    const bar = track && at ? (at.x + at.width / 2 - track.x) / track.width : 0
    const spinner = document.querySelector('[data-player] svg.text-brand')
    return {
      open: document.querySelector('[data-player]') !== null,
      opacity,
      says: button?.ariaLabel?.split(' ')[0] ?? '',
      clock: seconds(
        controls?.querySelector('[data-controls-bottom] time, .tabular-nums')
          ?.textContent,
      ),
      bar,
      paused: video?.paused ?? true,
      seeking: video?.seeking ?? false,
      time: video?.currentTime ?? 0,
      data: video?.readyState ?? 0,
      waiting: spinner?.checkVisibility() ?? false,
      moving: `${opacity}`,
    }
  }
}
export type PlayerLook = ReturnType<ReturnType<typeof playerLook>>

/** The faces, Você and what it opens (#4449). */
export const profileLook = () => {
  const visible = (one: Element) => one.checkVisibility()
  return () => {
    const dialog = [...document.querySelectorAll('[role=dialog]')].find((one) =>
      one.checkVisibility({ opacityProperty: true }),
    )
    const box = dialog?.getBoundingClientRect()
    const inBar = /^Perfil de (.+), trocar perfil$/u.exec(
      [
        ...document.querySelectorAll<HTMLElement>(
          'button[aria-label^="Perfil"]',
        ),
      ].find(visible)?.ariaLabel ?? '',
    )?.[1]
    const inPage = [
      ...document.querySelectorAll('main button[aria-current=true]'),
    ].find(visible)
    const picked = document.querySelector('li button[aria-busy=true]')
    return {
      who: document.documentElement.dataset.profile ?? '',
      /** The name each place says is watching. */
      shown: [
        ...(inBar ? [inBar] : []),
        ...(inPage
          ? [
              inPage.querySelector(':scope > span:not([aria-hidden])')
                ?.firstChild?.textContent ?? '',
            ]
          : []),
      ],
      menu: dialog !== undefined,
      faces: document.querySelectorAll('[role=dialog] li button').length,
      picked: picked !== null && getComputedStyle(picked).opacity !== '1',
      tab:
        [
          ...document.querySelectorAll<HTMLElement>(
            'nav a[data-tab][data-going], nav a[data-tab][aria-current=page]',
          ),
        ]
          .filter(visible)
          .toSorted(
            (a, b) =>
              Number('going' in b.dataset) - Number('going' in a.dataset),
          )[0]?.dataset.tab ?? '',
      path: location.pathname,
      page:
        [...document.querySelectorAll('h1')].find(visible)?.textContent ?? '',
      busy:
        document.querySelector(
          'main[aria-busy=true], main [aria-busy=true]:not(button), [data-hero-skeleton]',
        ) !== null,
      moving: `${Math.round(box?.top ?? 0)} ${dialog ? getComputedStyle(dialog).opacity : ''}`,
    }
  }
}
export type ProfileLook = ReturnType<ReturnType<typeof profileLook>>

/** The deck of a Presente's link (#4452). */
export const voteLook = () => () => {
  const deck = document.querySelector('dialog[open]')
  const card = deck?.querySelector('article:not([aria-hidden])')
  const behind = deck?.querySelector('article[aria-hidden]')
  const place = /Título (\d+) de (\d+)/u.exec(deck?.textContent ?? '')
  const picture = card?.querySelector('img')
  const { transform = 'none' } = card ? getComputedStyle(card) : {}
  const title = (one: Element | null | undefined) =>
    one?.querySelector('h2')?.textContent ?? ''
  return {
    place: Number(place?.[1] ?? 0),
    total: Number(place?.[2] ?? 0),
    title: title(card),
    behind: title(behind),
    /** The question about a title she saw. */
    question: card ? '' : title(deck),
    /** Whether the card's own picture is in place. */
    whole: !picture || (picture.complete && picture.naturalWidth > 0),
    transform,
    moving: `${transform} ${behind ? getComputedStyle(behind).transform : ''}`,
  }
}
export type VoteLook = ReturnType<ReturnType<typeof voteLook>>
