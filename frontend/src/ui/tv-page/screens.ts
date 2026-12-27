import type { ReceiverState } from '@filmes/finder/receiver'
import type { Casa, Code } from './site'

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

/** The screens, all in `root`. `site`: the address a phone opens. */
export function screens(root: HTMLElement, site: string) {
  function show(at: string, ...children: Child[]) {
    document.body.dataset['at'] = at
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
              'Leia o QR com um celular da Casa, ou digite o código em Controlar TV, nos Ajustes técnicos da Casa.',
            ),
            codeText(state.invite.code),
          ),
        remotesLine(state),
      ),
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
