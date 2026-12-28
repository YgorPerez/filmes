import { RATING_TITLE, ratingWords } from '../opening-rating'
import type { ReceiverState } from '@filmes/finder/receiver'
import { barClock } from '@filmes/finder/seek-drag'
import type { PlaybackPreferences } from '@filmes/finder/settings'
import {
  appearanceOf,
  subtitleHeight,
} from '@filmes/finder/subtitle-appearance'
import type { Casa, Code } from './site'
import type { Episode } from './sources'
import type { Button, Shown } from './stage'

// What the page of a TV's browser shows (#4024), drawn by hand: no React runs
// on the TVs it is for. Every text goes in as text.

type Child = Node | string | undefined

function element(tag: string, className: string, ...children: Child[]) {
  const made = document.createElement(tag)
  if (className) made.className = className
  for (const child of children) if (child) made.append(child)
  return made
}
const text = (tag: string, words: string, className = '') =>
  element(tag, className, words)

/** Two groups of four are read out more easily than eight letters. */
function codeText(code: string) {
  const shown = element(
    'p',
    'code',
    text('span', code.slice(0, 4)),
    text('span', code.slice(4)),
  )
  shown.setAttribute('aria-label', 'Código ' + code.split('').join(' '))
  return shown
}
function qr(svg: string, alt: string) {
  const image = document.createElement('img')
  image.className = 'qr'
  image.alt = alt
  image.src = 'data:image/svg+xml,' + encodeURIComponent(svg)
  return image
}
const panel = (picture: Child, ...words: Child[]) =>
  element('div', 'panel', picture, element('div', 'words', ...words))

/** Who can control this TV now, and who may come back. */
function remotesLine({ remotes }: ReceiverState) {
  if (remotes.length === 0) return
  const names = remotes.map(({ name, connected }) =>
    connected ? name + ' (conectado)' : name,
  )
  return text('p', 'Controles: ' + names.join(', '), 'quiet')
}

function button({ label }: Button) {
  const made = text('button', label) as HTMLButtonElement
  made.type = 'button'
  return made
}
function buttonsOf({ buttons, row }: Shown) {
  if (buttons.length === 0) return
  const group = element('div', row === 3 ? 'pad' : 'buttons')
  for (const each of buttons) group.append(button(each))
  return group
}

const heading = (words: string) => text('h1', words)
type Asked = NonNullable<Shown['question']>
function dotsOf(typed: number) {
  const dots = element('p', 'dots')
  dots.setAttribute('aria-label', `${typed} de 4 números`)
  for (let index = 0; index < 4; index++)
    dots.append(element('span', index < typed ? 'typed' : ''))
  return dots
}
const pinOf = ({ name, replaces, typed, trouble }: Asked): Child[] => [
  heading(`PIN de ${name}`),
  text(
    'p',
    'Digite aqui, com as setas e OK, ou no celular.' +
      (replaces ? ' O título de agora para.' : ''),
  ),
  dotsOf(typed),
  trouble === undefined ? undefined : alert(trouble),
]
const questionOf = (asked: Asked): Child[] =>
  asked.pin
    ? pinOf(asked)
    : [
        heading(`Assistir como ${asked.name}?`),
        text('p', 'O título de agora para, e o lugar dele fica guardado.'),
      ]
function alert(words: string) {
  const said = text('p', words, 'alert')
  said.setAttribute('role', 'alert')
  return said
}
type OnView = NonNullable<Shown['view']>
function stateWords({ playing, buffering }: OnView['playing']) {
  if (buffering) return 'Carregando…'
  return playing ? '' : 'Pausado'
}
const CAMERA =
  'Só abriu uma gravação feita no cinema: a imagem e o som são piores.'
function barOf({ name, playing }: OnView, camera?: true) {
  const { position, duration } = playing
  const done = element('div', 'done')
  if (duration > 0)
    done.style.width = Math.min(100, (position / duration) * 100) + '%'
  return element(
    'div',
    'bar',
    name && text('h2', name),
    camera && text('p', CAMERA),
    element('div', 'line', done),
    element(
      'p',
      'times',
      text('span', barClock(position)),
      text('span', stateWords(playing)),
      text('span', duration > 0 ? barClock(duration) : ''),
    ),
  )
}
type Loading = Extract<OnView, { at: 'loading' }>
function loadingWords({ tried, camera, preparing }: Loading) {
  if (preparing)
    return 'O serviço de debrid está preparando o arquivo. Isso pode levar até 2 minutos.'
  if (camera) return CAMERA
  return tried === 0
    ? 'Procurando um arquivo que esta TV abra…'
    : `Tentando outro arquivo · ${tried + 1}ª tentativa`
}
const loadingOf = (view: Loading) => [
  heading(view.name ?? 'Abrindo o título…'),
  text('p', loadingWords(view)),
]
const soundOf = () => [
  heading('Aperte OK para começar'),
  text(
    'p',
    'O navegador desta TV só liga o som depois de um botão do controle dela.',
  ),
]
const nextOf = ({ code, title }: Episode, seconds?: number): Child[] => [
  heading('Próximo episódio'),
  text('p', [code, title].filter(Boolean).join(' · ')),
  seconds === undefined
    ? undefined
    : text('p', `Começa em ${seconds} s`, 'quiet'),
]
function viewOf(view: OnView, bar: boolean): Child[] {
  switch (view.at) {
    case 'loading':
      return loadingOf(view)
    case 'ask':
      return [
        view.name ? heading(view.name) : undefined,
        alert(view.asks.message),
      ]
    case 'sound':
      return soundOf()
    case 'next':
      return nextOf(view.episode, view.seconds)
    case 'playing':
      return [
        view.pick && text('p', view.pick, 'bar'),
        bar ? barOf(view, view.camera) : undefined,
      ]
  }
}
function seal(rating: NonNullable<Shown['rating']>) {
  const badge = text('span', rating)
  badge.dataset['rating'] = rating
  const visible = element('span', '', badge, RATING_TITLE)
  visible.setAttribute('aria-hidden', 'true')
  const card = element(
    'div',
    'rating',
    visible,
    text('span', ratingWords(rating), 'spoken'),
  )
  card.setAttribute('role', 'status')
  return card
}

function stageOf({
  question,
  view,
  bar,
  failure,
  rating,
}: Shown): [string, Child[]] {
  if (question) return ['question', questionOf(question)]
  if (view) return [view.at, [...viewOf(view, bar), rating && seal(rating)]]
  return ['failure', [heading('Este título não abriu'), alert(failure!)]]
}

/** A part of a colour, `share` from 0 to 1, as Chromium 68 reads it: it has no
 * `color-mix`. */
const partOf = (colour: string, share: number) =>
  colour +
  Math.round(share * 255)
    .toString(16)
    .padStart(2, '0')

/** What a line of the size of 100% takes of the picture's height, in percent
 * (`.cues`), and how much stays free over the highest one. */
const LINE = 6.5
const EDGE = 3

/** The page draws the subtitles itself, by the profile's look (#2045, #3944). */
export function dressLine(line: HTMLElement, profile: PlaybackPreferences) {
  const look = appearanceOf(profile)
  const scale = look.subtitleScale / 100
  line.dataset['edge'] = look.subtitleEdge
  line.dataset['font'] = look.subtitleFont
  const edge = look.subtitleEdgeColor
  const variables = {
    '--cue-color': look.subtitleColor,
    '--cue-line': String(look.subtitleEdgeWidth / 100),
    '--cue-edge': edge,
    '--cue-edge-soft': partOf(edge, 0.55),
    '--cue-back': partOf(
      look.subtitleBackgroundColor,
      look.subtitleBackground / 100,
    ),
  }
  for (const [name, value] of Object.entries(variables))
    line.style.setProperty(name, value)
  line.style.fontSize = scale + 'em'
  // No higher than three lines fit in the picture, as in the app (#3419).
  const most = 100 - EDGE - 3 * LINE * scale
  const height = Math.min(subtitleHeight(look.subtitlePosition), most)
  line.closest<HTMLElement>('.cues')!.style.bottom = height + '%'
  document.body.classList.toggle('high-cues', height + 1.5 * LINE * scale > 50)
}

/** The screens, all in `root`. `site`: the address a phone opens. */
export function screens(root: HTMLElement, site: string) {
  function show(at: string, ...children: Child[]) {
    document.body.dataset['at'] = at
    document.body.classList.remove('film')
    root.textContent = ''
    for (const child of children) if (child) root.append(child)
  }
  return {
    pairing: ({ code, qrSvg }: Code) =>
      show(
        'pairing',
        text('h1', 'Conecte esta TV à sua Casa'),
        panel(
          qr(qrSvg, 'QR para conectar esta TV'),
          text('p', 'Aponte a câmera do celular para o QR e escolha a Casa.'),
          text(
            'p',
            `Sem câmera? No celular, entre no Finder em ${site}/tv e digite:`,
          ),
          codeText(code),
        ),
      ),
    trouble: (why: 'busy' | 'offline') =>
      show(
        'trouble',
        text(
          'h1',
          why === 'busy'
            ? 'Muitos códigos pedidos'
            : 'Sem conexão com o Finder',
        ),
        text(
          'p',
          why === 'busy'
            ? 'Esta rede pediu muitos códigos. Um novo aparece aqui em alguns minutos.'
            : 'Confira a internet da TV. A tela volta sozinha.',
        ),
      ),
    /** The browser did not keep the cookie: it would pair for ever. */
    forgetful: () =>
      show(
        'trouble',
        text('h1', 'Este navegador não guarda a conexão'),
        text(
          'p',
          'Permita cookies nas configurações do navegador da TV, saia da navegação privada e abra esta página de novo.',
        ),
      ),
    waiting: ({ name }: Casa, state: ReceiverState) =>
      show(
        'waiting',
        text('h1', state.open ? 'Pronta para assistir' : 'Conectando…'),
        element(
          'p',
          '',
          'Esta TV está em ',
          text('strong', name),
          '. Escolha um título no celular ou no computador e mande para cá.',
        ),
        state.invite &&
          panel(
            state.invite.qrSvg
              ? qr(state.invite.qrSvg, 'QR para conectar um celular')
              : undefined,
            text('h2', 'Conectar celular'),
            text(
              'p',
              'Leia o QR com um celular da Casa, ou digite o código em Controlar TV, na página da Casa.',
            ),
            codeText(state.invite.code),
          ),
        remotesLine(state),
      ),
    /** On a Chromecast (#4029), with nothing playing. */
    casting: (opening = false) =>
      show(
        'waiting',
        text('h1', opening ? 'Abrindo o título…' : 'Pronto para transmitir'),
        text(
          'p',
          opening
            ? 'Ele começa de onde você parou.'
            : 'No Chrome, abra um título no Finder e escolha Transmitir em Opções.',
        ),
      ),
    /** What the stage has on: a question, a title or why it did not play. */
    stage(shown: Shown) {
      const [at, words] = stageOf(shown)
      const next = element('div', '', ...words, buttonsOf(shown))
      // The same words stay where they are: a screen reader would say them
      // again at each arrow.
      if (
        document.body.dataset['at'] !== at ||
        root.innerHTML !== next.innerHTML
      )
        show(at, ...Array.from(next.childNodes))
      // The picture shows behind what is asked over it.
      document.body.classList.toggle('film', shown.view !== undefined)
      const buttons = root.querySelectorAll('button')
      shown.buttons.forEach(({ press }, index) => {
        buttons[index]!.onclick = press
      })
      buttons[shown.at]?.focus()
    },
    /** Another tab has the TV; OK brings it back here. */
    taken: () =>
      new Promise<void>((resume) => {
        const button = text('button', 'Usar aqui') as HTMLButtonElement
        button.type = 'button'
        button.onclick = () => resume()
        show(
          'taken',
          text('h1', 'O Finder está aberto em outra aba'),
          text('p', 'Só uma delas recebe os títulos desta TV.'),
          button,
        )
        button.focus()
      }),
  }
}
export type Screens = ReturnType<typeof screens>
