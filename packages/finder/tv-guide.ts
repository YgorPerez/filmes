// Finder na sua TV (#4021, spec #4020): the kinds of TV, the one path that
// works on each and the sticks to suggest. The site draws it at `/na-tv`, and
// the app opens that page.
import { isTestedTvKind, type TestedTvKind } from '@filmes/engine/tv-kinds'
import { LINK_HOST } from './app-links.ts'

/** `other` has no path of its own to prove. */
export type TvKind = TestedTvKind | 'other'

/** What the page asks: a kind, or a Fire TV whose system she has yet to
 * read. */
export type TvChoice = TvKind | 'fire-tv'

export const TV_GUIDE_PATH = '/na-tv'

/** The short address that answers with the stable APK. */
export const APK_PATH = '/apk'

/** The page of a TV's own browser. */
const TV_PAGE = `${LINK_HOST}/tv`

/** The number Downloader takes in place of an address, made outside the repo
 * for `APK_PATH`. With none, the guide shows the short address. */
export const DOWNLOADER_CODE: string | undefined = undefined

export const TV_GUIDE = {
  title: 'Finder na sua TV',
  lead: 'Escolha a sua TV para ver como colocar o Finder nela.',
  /** The rows that open the guide, on the site and in the app. */
  open: 'Como colocar o Finder na TV',
  steps: 'Passo a passo',
  work: 'Funcionam',
  avoid: 'Não aceitam o aplicativo',
  /** Beside the TV page's steps, for a Dono whose Casa may ask for the Chave
   * do Finder (#4022). */
  keyLead:
    'A página da TV toca por uma chave de debrid, e a sua Casa ainda não tem uma.',
  /** On a kind no title was watched whole on (#4028). */
  testing: 'Em teste',
  testingLead:
    '“Em teste” quer dizer que ninguém assistiu ainda a um título inteiro neste tipo de TV. Pode ser que algo não funcione.',
  keyRequest: (casa: string) => `Pedir a Chave do Finder para ${casa}`,
} as const

type Row = { choice: TvChoice; label: string; hint: string }

export const TV_CHOICES: readonly [Row, ...Row[]] = [
  {
    choice: 'fire-tv',
    label: 'Fire TV',
    hint: 'Fire TV Stick, Fire TV Cube ou uma TV que já vem com Fire TV',
  },
  {
    choice: 'android-tv',
    label: 'Android TV ou Google TV',
    hint: 'A TV ou o aparelho ligado nela tem a loja Google Play',
  },
  {
    choice: 'samsung-lg',
    label: 'Samsung ou LG',
    hint: 'De 2020 em diante',
  },
  {
    choice: 'chromecast',
    label: 'Chromecast sem Google TV',
    hint: 'O modelo sem controle remoto próprio',
  },
  {
    choice: 'other',
    label: 'Outra TV',
    hint: 'Roku, Vidaa, TVs de antes de 2020 e as demais',
  },
]

/** How to tell the two systems of a Fire TV apart, before any install. */
export const FIRE_TV = {
  title: 'Qual é o sistema da sua Fire TV?',
  lead: 'Na TV, abra Configurações › Minha Fire TV › Sobre e veja o nome do sistema. O caminho muda de um para o outro.',
} as const

export const FIRE_TV_ANSWERS: readonly Row[] = [
  {
    choice: 'fire-os',
    label: 'Aparece “Fire OS” e um número',
    hint: 'Stick HD de 2024, Lite, 4K Plus, 4K Max, Cube e TVs que já vêm com Fire TV',
  },
  {
    choice: 'vega-os',
    label: 'Aparece só “OS”',
    hint: 'É o Vega OS: Stick 4K Select (2025), Stick HD de 2026 e Stick 4K de 3ª geração',
  },
]

export type TvStep = {
  text: string
  /** What she types on the TV, alone and large. */
  typed?: string
}

export type TvGuide = {
  title: string
  lead: string
  steps: readonly TvStep[]
  notes: readonly string[]
  /** What to do when the steps fail. */
  fallback?: { title: string; lead: string; steps: readonly TvStep[] }
  sticks?: { work: readonly string[]; avoid: readonly string[] }
}

const MENUS =
  'Os nomes dos menus podem mudar um pouco de uma versão para outra.'

const TV_PAGE_STEPS: readonly TvStep[] = [
  { text: 'Na TV, abra o navegador de internet e digite:', typed: TV_PAGE },
  {
    text: 'A TV mostra um QR. Leia com o celular e confirme. Qualquer pessoa da Casa confirma, com a própria conta ou com a senha da Casa.',
  },
  {
    text: 'No celular, comece um título. No player, abra Opções e escolha Ver na TV.',
  },
]

const FALLBACK = {
  title: 'Não conseguiu instalar?',
  lead: 'O Finder também abre no navegador da TV, sem instalar nada.',
  steps: TV_PAGE_STEPS,
} as const

const download = (code: string | undefined): TvStep => ({
  text: code
    ? 'Abra o Downloader, permita o que ele pedir e digite este código:'
    : 'Abra o Downloader, permita o que ele pedir e digite este endereço:',
  typed: code ?? LINK_HOST + APK_PATH,
})

const SIGN_IN: TvStep = {
  text: 'Abra o Finder. Leia com o celular o QR que a TV mostra, ou entre com a senha da Casa.',
}

/** The path of one kind of TV, with Downloader's `code` when there is one. */
export function tvGuide(
  kind: TvKind,
  code: string | undefined = DOWNLOADER_CODE,
): TvGuide {
  switch (kind) {
    case 'fire-os':
      return {
        title: 'Fire TV com Fire OS',
        lead: 'O Finder é um aplicativo nesta TV. Você o instala com o Downloader.',
        steps: [
          { text: 'Na loja de apps da Fire TV, procure Downloader e instale.' },
          {
            text: 'Abra Configurações › Minha Fire TV › Sobre. Aperte OK 7 vezes em cima do nome do aparelho, até a TV liberar as Opções do desenvolvedor.',
          },
          {
            text: 'Volte uma tela, abra Opções do desenvolvedor › Instalar apps desconhecidos e ative o Downloader.',
          },
          download(code),
          { text: 'Quando o download terminar, escolha Instalar.' },
          SIGN_IN,
        ],
        notes: [MENUS],
        fallback: FALLBACK,
      }
    case 'android-tv':
      return {
        title: 'Android TV ou Google TV',
        lead: 'O Finder é um aplicativo nesta TV. Você o instala com o Downloader.',
        steps: [
          { text: 'Na Google Play da TV, procure Downloader e instale.' },
          download(code),
          {
            text: 'Quando o download terminar, escolha Instalar. O Android pede permissão para o Downloader instalar apps: permita, volte e escolha Instalar de novo.',
          },
          SIGN_IN,
        ],
        notes: [MENUS],
        fallback: FALLBACK,
      }
    case 'vega-os':
      return {
        title: 'Fire TV com Vega OS',
        lead: 'Esta Fire TV não aceita instalar o Finder. Ele abre no navegador da TV.',
        steps: TV_PAGE_STEPS,
        notes: [],
      }
    case 'samsung-lg':
      return {
        title: 'Samsung ou LG',
        lead: 'Estas TVs não aceitam instalar o Finder. Nas de 2020 em diante, ele abre no navegador da TV.',
        steps: TV_PAGE_STEPS,
        notes: [],
      }
    case 'chromecast':
      return {
        title: 'Chromecast sem Google TV',
        lead: 'O título começa no site, no Chrome, e passa para a TV.',
        steps: [
          {
            text: 'Conecte um celular Android ou um computador ao mesmo Wi-Fi do Chromecast.',
          },
          {
            text: 'Abra o Chrome, entre no site e comece um título:',
            typed: LINK_HOST,
          },
          {
            text: 'No player, abra Opções, escolha Transmitir e depois o seu Chromecast.',
          },
        ],
        notes: [
          'Um iPhone ou iPad não transmite para o Chromecast.',
          'Alguns títulos ainda não abrem nele.',
        ],
      }
    case 'other':
      return {
        title: 'Outra TV',
        lead: 'O Finder não funciona direto em Roku, em Vidaa nem em TVs de antes de 2020. Um aparelho ligado na entrada HDMI resolve.',
        steps: [],
        notes: [
          'Confira o nome e o ano na caixa antes de comprar: os modelos são parecidos.',
        ],
        sticks: {
          work: [
            'Fire TV Stick HD de 2024 (1ª geração)',
            'Fire TV Stick Lite',
            'Fire TV Stick 4K Plus',
            'Fire TV Stick 4K Max',
            'Fire TV Cube',
          ],
          avoid: [
            'Fire TV Stick 4K Select (2025)',
            'Fire TV Stick HD de 2026 (2ª geração)',
            'Fire TV Stick 4K de 3ª geração',
          ],
        },
      }
  }
}

/** Whether the guide says "em teste" on a kind, given the `proven` ones. */
export const inTesting = (kind: TvKind, proven: readonly TestedTvKind[]) =>
  isTestedTvKind(kind) && !proven.includes(kind)

/** Each choice in the guide's address. */
const ADDRESSES: Readonly<Record<TvChoice, string>> = {
  'fire-tv': 'fire-tv',
  'fire-os': 'fire-os',
  'vega-os': 'vega-os',
  'android-tv': 'android-tv',
  'samsung-lg': 'samsung-lg',
  chromecast: 'chromecast',
  other: 'outra',
}

/** The guide's address, open at a choice. */
export const tvGuidePath = (choice?: TvChoice) =>
  choice ? `${TV_GUIDE_PATH}?tv=${ADDRESSES[choice]}` : TV_GUIDE_PATH

/** The choice an address names; none for one it does not know. */
export const tvChoice = (address: string | null | undefined) =>
  (Object.keys(ADDRESSES) as TvChoice[]).find(
    (choice) => ADDRESSES[choice] === address,
  )
