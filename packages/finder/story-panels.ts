import type { LanguageMark } from './language-flags'
import type {
  PanelAsk,
  PanelFrame,
  PanelRow,
  PanelSection,
} from './remote-panels'

// The TV that answers for its panels in the remotes' stories (#3765, #3766), with
// what a player with 60 subtitles says of them (`PlayerPanel.kt`).

/** A row, and what it does: another page, or a pick. */
type Line = Omit<PanelRow, 'row' | 'versions'> & {
  page?: () => Page
  pick?: () => void
  /** What the arrow beside the row opens. */
  versions?: () => Page
}
type Section = Omit<PanelSection, 'rows' | 'under' | 'stepper' | 'slider'> & {
  rows?: Line[]
  under?: Line[]
  stepper?: Omit<NonNullable<PanelSection['stepper']>, 'row'> & {
    move: (by: number) => void
  }
  slider?: Omit<NonNullable<PanelSection['slider']>, 'row'> & {
    move: (value: number) => void
  }
}
type Page = { title: string; sections: () => Section[] }

const PT: LanguageMark = { code: 'PT', flag: 'BR' }
const EN: LanguageMark = { code: 'EN', flag: 'US' }
const LAT: LanguageMark = { code: 'LAT', flag: 'MX' }
const LANGUAGES: [name: string, mark: LanguageMark, count: number][] = [
  ['Português', PT, 20],
  ['Alemão', { code: 'DE' }, 1],
  ['Espanhol', { code: 'ES', flag: 'ES' }, 11],
  ['Francês', { code: 'FR' }, 8],
  ['Inglês', EN, 20],
]
const LOOKS = ['Padrão', 'Grande e legível', 'Amarelo clássico', 'Com fundo']
const SOURCES = [
  { quality: '4K', hdr: 'HDR', size: '18,2 GB', channels: '5.1' },
  { quality: '1080p', size: '4,1 GB', channels: '5.1', notes: ['recomendada'] },
  { quality: '1080p', size: '2,3 GB', channels: 'estéreo', guessed: true },
  { quality: '720p', size: '1,8 GB', channels: 'estéreo' },
] satisfies Partial<NonNullable<PanelRow['card']>>[]

/** `direct`: the TV hands the sound on without decoding it. */
function pages(direct = false) {
  const now = {
    voice: 'Inglês (original)',
    subtitle: 'Português 2',
    tenths: 0,
    height: 8,
    look: 'Padrão',
    quality: 'Automática',
    season: 1,
    episode: 'T1E2 · Plataforma 2',
    speed: 'Normal',
    picture: 'Ajustar',
    film: 100,
    reported: false,
  }
  const pick = (
    what:
      | 'voice'
      | 'subtitle'
      | 'look'
      | 'quality'
      | 'speed'
      | 'picture'
      | 'episode',
  ) =>
    function line(label: string, more: Partial<Line> = {}): Line {
      return {
        label,
        selected: now[what] === label,
        pick: () => (now[what] = label),
        ...more,
      }
    }
  const page = (label: string, title: string, sections: Page['sections']) => ({
    label,
    opens: true as const,
    page: () => ({ title, sections }),
  })
  /** A language, on when one of its versions is, with the others behind its
   * arrow. */
  const language = (name: string, mark: LanguageMark, count: number): Line => {
    const numbers = Array.from(
      { length: count },
      (_, at) => `${name} ${at + 1}`,
    )
    return {
      label: name,
      mark,
      selected: numbers.includes(now.subtitle),
      pick: () => (now.subtitle = numbers[0]!),
      versions:
        count > 1
          ? () => ({
              title: name,
              sections: () => [
                {
                  title: name,
                  rows: numbers.map((label) =>
                    pick('subtitle')(label, { mark }),
                  ),
                },
              ],
            })
          : undefined,
    }
  }
  const time = (): Section[] => [
    {
      title: 'Legenda fora de tempo?',
      note: 'Legenda atrasada, −; adiantada, +.',
      stepper: {
        value:
          (now.tenths > 0 ? '+' : now.tenths ? '−' : '') +
          (Math.abs(now.tenths) / 10).toFixed(1).replace('.', ',') +
          ' s',
        less: '−',
        more: '+',
        lessSpoken: 'Adiantar a legenda 0,1 segundo',
        moreSpoken: 'Atrasar a legenda 0,1 segundo',
        holds: true,
        move: (by) => (now.tenths += by),
      },
    },
    {
      title: 'Legenda fora de tempo?',
      rows: [
        { label: 'Sincronizar automaticamente' },
        { label: 'Voltar ao tempo original', pick: () => (now.tenths = 0) },
      ],
    },
  ]
  const look = (): Section[] => [
    {
      title: 'Aparência',
      note: 'Legendas em imagem ou gravadas no vídeo não aceitam mudanças de estilo.',
      rows: LOOKS.map((label) => pick('look')(label)),
      slider: {
        name: 'Altura da legenda',
        min: 5,
        max: 80,
        step: 1,
        value: now.height,
        said: now.height + '%',
        move: (value) => (now.height = value),
      },
    },
  ]
  const sources = (): Section[] => [
    {
      title: 'Fonte',
      rows: SOURCES.map((card, at) => ({
        label: `${card.quality}, ${card.size}`,
        section: card.quality,
        selected: at === 1,
        card: {
          notes: [],
          ...card,
          languages: [EN, PT, LAT],
          more: at ? undefined : 2,
        },
      })),
    },
  ]
  const technical = (): Section[] => [
    {
      title: 'Dados técnicos',
      facts: [
        {
          label: 'Fonte',
          value: 'Fonte 2',
          notes: ['no lugar de uma fonte que não abriu'],
        },
        {
          label: 'Arquivo',
          value: 'Estacao.Norte.S01E02.1080p.WEB-DL.DDP5.1.H.264-FAROL.mkv',
          kind: 'file',
        },
        { label: 'Vídeo', value: 'H.264' },
        { label: 'Idiomas', value: 'Inglês, português e espanhol latino' },
        { label: 'Voz', value: 'Inglês · 5.1' },
        { label: 'Legenda', value: 'Português 1' },
      ],
    },
  ]
  const speed = (): Section[] => [
    {
      title: 'Velocidade',
      rows: ['0,75×', 'Normal', '1,25×', '1,5×', '2×'].map((label) =>
        pick('speed')(label),
      ),
    },
  ]
  const picture = (): Section[] => [
    {
      title: 'Imagem',
      rows: ['Ajustar', 'Preencher', 'Esticar'].map((label) =>
        pick('picture')(label),
      ),
    },
  ]
  const film = (): Section[] => [
    {
      title: 'Volume do filme',
      slider: {
        name: 'Volume do filme',
        min: 0,
        max: 200,
        step: 10,
        value: now.film,
        said: now.film + '%',
        move: (value) => (now.film = value),
      },
      under: [
        { label: 'Mudo', pick: () => (now.film = 0) },
        { label: 'Voltar a 100%', pick: () => (now.film = 100) },
      ],
    },
  ]
  const undecoded = (): Section[] => [
    {
      title: 'Volume do filme',
      note: 'O som vai direto para a soundbar ou o receiver. Mude o volume por lá.',
    },
  ]
  const report = (): Section[] =>
    now.reported
      ? [{ title: 'Relatar problema', note: 'Problema enviado. Obrigado!' }]
      : [
          {
            title: 'Relatar problema',
            note: 'Mande o que está acontecendo agora, para a gente repetir e consertar.',
          },
          {
            title: 'O que vai junto',
            facts: [
              { label: 'Título', value: 'Estação Norte' },
              { label: 'O quê', value: 'Reprodução' },
              { label: 'Posição', value: '25:20' },
              { label: 'Legenda', value: 'Português 1' },
              { label: 'Aparelho', value: 'TV · Smart TV Pro' },
            ],
            rows: [
              page(
                'Arquivo e últimos passos',
                'Arquivo e últimos passos',
                () => [
                  {
                    title: 'Arquivo e últimos passos',
                    facts: [
                      { label: 'Nome', value: 'Estacao.Norte.S01E02.mkv' },
                      { value: '1,5 s antes · start' },
                    ],
                  },
                ],
              ),
            ],
          },
          {
            title: '',
            note: 'Vai com a sua Conta, se você entrou com uma. Só a administração lê, e some em 30 dias.',
            rows: [{ label: 'Enviar', pick: () => (now.reported = true) }],
          },
        ]
  return {
    episodes: {
      title: 'Episódios',
      sections: () => [
        {
          title: 'Episódios',
          stepper: {
            value: 'Temporada ' + now.season,
            less: '‹',
            more: '›',
            lessSpoken: 'Temporada anterior',
            moreSpoken: 'Próxima temporada',
            move: (by) =>
              (now.season = Math.min(3, Math.max(1, now.season + by))),
          },
        },
        {
          title: 'Episódios',
          rows: Array.from({ length: 8 }, (_, at) =>
            pick('episode')(`T${now.season}E${at + 1} · Plataforma ${at + 1}`, {
              disabled: now.season === 3 && at > 4 ? true : undefined,
            }),
          ),
        },
      ],
    },
    details: {
      title: 'Detalhes',
      sections: () => [
        {
          title: 'Detalhes',
          facts: [
            { value: 'Estação Norte', kind: 'title' },
            { value: 'T1E2 · Plataforma 2', kind: 'subtitle' },
            { value: '2015 · 52 min · Drama', kind: 'quiet', seal: '14' },
            {
              value:
                'Numa estação de trem que ninguém mais usa, uma controladora encontra um horário que não está em tabela nenhuma.',
            },
            {
              value: 'Nota prevista: 4,5 de 5 estrelas · IMDb 7,8',
              marked: 'Nota prevista: 4,5 de 5 estrelas'.length,
            },
            { label: 'Direção', value: 'Lia Prado' },
            { label: 'Elenco', value: 'Noa Vidal, Rui Sá, Bia Melo' },
          ],
        },
        {
          title: 'Em reprodução',
          card: {
            quality: '1080p',
            size: '4,1 GB',
            channels: '5.1',
            languages: [EN, PT, LAT],
            notes: [],
            spoken: '1080p, 4,1 GB, áudio em inglês, 5.1',
          },
          rows: [page('Dados técnicos', 'Dados técnicos', technical)],
        },
      ],
    },
    options: {
      title: 'Opções',
      sections: () => [
        {
          title: 'Opções',
          rows: [
            { ...page('Velocidade', 'Velocidade', speed), note: now.speed },
            { ...page('Imagem', 'Imagem', picture), note: now.picture },
            {
              ...page('Volume do filme', 'Volume do filme', () =>
                direct ? undecoded() : film(),
              ),
              note: direct ? undefined : now.film + '%',
            },
            page('Relatar problema', 'Relatar problema', report),
          ],
        },
      ],
    },
    voice: {
      title: 'Voz',
      sections: () => [
        {
          title: 'Voz',
          rows: [
            pick('voice')('Inglês (original)', { note: '5.1' }),
            pick('voice')('Português', { note: 'estéreo' }),
            pick('voice')('Espanhol', { unsure: true }),
          ],
        },
      ],
    },
    subtitles: {
      title: 'Legenda',
      sections: () => [
        {
          title: 'Legenda',
          rows: [
            pick('subtitle')('Desligada'),
            ...LANGUAGES.map((each) => language(...each)),
          ],
          credit: {
            text: 'Legendas do OpenSubtitles.com',
            url: 'https://www.opensubtitles.com',
          },
        },
        {
          title: 'Legenda',
          rows: [
            page('Legenda fora de tempo?', 'Legenda fora de tempo?', time),
            { ...page('Aparência', 'Aparência', look), note: now.look },
          ],
        },
      ],
    },
    quality: {
      title: 'Qualidade',
      sections: () => [
        {
          title: 'Qualidade',
          rows: [
            pick('quality')('Automática', { note: 'agora em 1080p' }),
            pick('quality')('4K', { note: '18,2 GB' }),
            pick('quality')('1080p', { note: '4,1 GB' }),
            pick('quality')('720p', { note: '1,8 GB · só em inglês' }),
            page('Ver todas as fontes (4)', 'Fonte', sources),
          ],
        },
      ],
    },
  } satisfies Record<string, Page>
}

/** What `ask` sends to that TV; `say` hears each answer. */
export function tvPanels(say: (frame: PanelFrame) => void, direct?: boolean) {
  const all: Record<string, Page> = pages(direct)
  let stack: Page[] = []
  let sample = 0
  let does: ((ask: { by?: number; value?: number }) => void)[] = []

  function numbered(line: Line): PanelRow {
    const { page, pick, versions, ...said } = line
    const opens = (next: () => Page) => () => {
      stack.push(next())
      sample++
    }
    const row = does.push(page ? opens(page) : () => pick?.()) - 1
    if (!versions) return { ...said, row }
    return { ...said, row, versions: does.push(opens(versions)) - 1 }
  }
  function answer(name: string) {
    does = []
    const sections = stack
      .at(-1)!
      .sections()
      .map((section): PanelSection => {
        const { rows, slider, under, stepper, ...rest } = section
        const said: PanelSection = { ...rest, rows: rows?.map(numbered) }
        if (slider) {
          const { move, ...drawn } = slider
          does.push(({ value }) => value !== undefined && move(value))
          said.slider = { ...drawn, row: does.length - 1 }
        }
        said.under = under?.map(numbered)
        if (stepper) {
          const { move, ...drawn } = stepper
          does.push(({ by }) => by !== undefined && move(by))
          said.stepper = { ...drawn, row: does.length - 1 }
        }
        return said
      })
    const { title } = stack.at(-1)!
    const back = stack.at(-2)?.title
    // As over the network, it comes after the button did its part.
    const frame = {
      type: 'panel',
      name,
      sample,
      title,
      back,
      sections,
    } as const
    setTimeout(() => say(frame))
  }
  return (ask: PanelAsk) => {
    if (ask.do === 'close') return
    if (ask.do === 'open') stack = [all[ask.name]!]
    // A number of an older page is refused, and the panel said again.
    else if ('sample' in ask && ask.sample === sample) {
      if (ask.do === 'take') does[ask.row]?.(ask)
      else stack.pop()
    }
    if (ask.do !== 'take') sample++
    answer(ask.name)
  }
}
