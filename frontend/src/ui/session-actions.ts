import {
  buttonClass,
  CHOSEN_PRESSED,
  PRESSED_PILL,
  type ButtonSize,
  type ButtonVariant,
} from './ds/button-class'
import { cx } from './ds/cx'
import type { ImportSource } from '#/content/gallery-search'
import type { BillboardReaction } from '@filmes/engine'
import { ratingText } from './ds/nota'

export type ControlValues =
  | [string, string][]
  | Record<string, string | number | undefined | null | readonly string[]>

/** Collect a custom control's current value with the native controls, including
 * when a preview reads the form. React removes the listener on unmount. */
export const controlValues =
  (values: ControlValues | (() => ControlValues)) =>
  (element: HTMLElement | null) => {
    const form = element?.closest('form')
    if (!element || !form) return
    const add = ({ formData }: FormDataEvent) => {
      if (element.closest('fieldset[disabled]')) return
      const data = typeof values === 'function' ? values() : values
      for (const [name, value] of Array.isArray(data)
        ? data
        : Object.entries(data)) {
        if (value == null) continue
        if (typeof value === 'object')
          for (const entry of value) formData.append(name, entry)
        else formData.append(name, String(value))
      }
    }
    form.addEventListener('formdata', add)
    return () => form.removeEventListener('formdata', add)
  }

export const SEEN_AND_RATING = {
  label: 'Já vistos e classificação',
  rating: 'Classificação',
}

// The Hoje screens' buttons in the Sala de cinema (#991, DESIGN.md
// Buttons), under the names the screens already used: `primary` and `big`
// are the screen's one velvet button (`big` the whole width, 52px);
// `option` is every other action, secondary, and reads as chosen when
// pressed (`aria-pressed`: the one chosen look of `ds/chosen.ts`, the
// velvet outline on the light velvet, in bold, #1215, #1350; never only the colour, since the screen reader
// hears "pressionado"); `commit` is the
// decisive step of a form when the velvet is taken, the secondary in bold;
// `link` is the quiet one, with no inline padding, so its words line up
// with the column's edge on their own row (#1462). A `className` passed in replaces the classes it
// conflicts with.

export type SessionButtonVariant =
  | 'primary'
  | 'big'
  | 'option'
  | 'commit'
  | 'link'
  | 'toggle'
  | 'toggle-compact'
  | 'toggle-subtle'
  | 'opener'
  | 'send'
  | 'digit'
  | 'skip'
  | 'tool'

const PRESSED_OPTION = `aria-pressed:border-2 ${CHOSEN_PRESSED}`

/** The room's button each name stands for, and what it adds. */
const LOOKS: Record<
  SessionButtonVariant,
  { variant?: ButtonVariant; size?: ButtonSize; adds?: string }
> = {
  primary: {},
  big: { size: 'lg' },
  option: {
    variant: 'secondary',
    adds: PRESSED_OPTION,
  },
  commit: { variant: 'secondary', adds: 'font-bold' },
  link: { variant: 'quiet', adds: 'justify-start px-0' },
  // An option with its ✓ before the word, the same width pressed or not.
  toggle: {
    variant: 'secondary',
    adds: cx(PRESSED_OPTION, 'gap-sm', PRESSED_PILL),
  },
  // The Trocar and Já vi row's tighter pill: 16px a side, and pressed 8px a side around the smaller ✓ and its gap, so
  // the ✓ and the word never touch the outline (#272, #277, #1093, #1238).
  'toggle-compact': {
    variant: 'secondary',
    adds: cx(PRESSED_OPTION, 'gap-0.5 px-2xl aria-pressed:px-sm'),
  },
  // The same on a card: no fill, small words.
  'toggle-subtle': {
    variant: 'secondary',
    adds: cx(
      PRESSED_OPTION,
      'gap-0.5 border-line bg-transparent px-2xl text-control-s aria-pressed:px-sm',
    ),
  },
  // "Já vi ▾" (#1409): chosen by `data-chosen`, since it opens a sheet and is not pressed.
  opener: {
    variant: 'secondary',
    adds: 'gap-xs border-line bg-transparent px-xl text-control-s data-chosen:border-brand data-chosen:bg-brand-tint data-chosen:font-bold data-chosen:text-fg',
  },
  // The Cartaz's Enviar: outlined and at full ink while there is nothing to send.
  send: {
    adds: 'disabled:border-(length:--border-width-stroke) disabled:border-line-strong disabled:bg-sunken disabled:text-fg-2 disabled:opacity-100',
  },
  // A Nota of the 1 to 10 strip.
  digit: {
    variant: 'secondary',
    adds: cx(PRESSED_OPTION, 'px-0 tabular-nums'),
  },
  // The quiet one beside other words, not on its own row.
  skip: { variant: 'quiet', adds: 'justify-start px-sm' },
  // The vote's bar: quiet, in ink, with its icon.
  tool: { variant: 'quiet', adds: 'justify-start gap-xs px-sm text-fg' },
}

/** The `Button` props of a name, for `SessionButton`. */
export function sessionLook(
  name: SessionButtonVariant = 'primary',
  className?: string,
) {
  const { adds, ...look } = LOOKS[name]
  return { ...look, className: cx('disabled:opacity-60', adds, className) }
}

/** Its classes, for a link that looks like one. */
export function buttonVariants({
  variant,
  className,
}: { variant?: SessionButtonVariant; className?: string } = {}) {
  return buttonClass(sessionLook(variant, className))
}

// "Traga o seu gosto" (#1512) and, for another Pessoa, "Traga o gosto de João" (#1538): every source the import
// reads.

export const BRING_TASTE = {
  title: (name: string, self: boolean) =>
    self ? 'Traga o seu gosto' : `Traga o gosto de ${name}`,
  text: (name: string, self: boolean) =>
    self
      ? 'Traga as notas e os filmes que você já viu de outro site: cada um entra direto no seu gosto.'
      : `Traga as notas e os filmes que ${name} já viu de outro site: cada um entra direto no gosto de ${name}.`,
  sources: (self: boolean) =>
    ({
      letterboxd: { name: 'Letterboxd', hint: 'o perfil ou o ZIP do export' },
      trakt: { name: 'Trakt', hint: 'a conta, o perfil ou o ZIP' },
      imdb: {
        name: 'IMDb',
        hint: self ? 'o CSV das suas notas' : 'o CSV das notas',
      },
      netflix: { name: 'Netflix', hint: 'o histórico de um perfil' },
      tvtime: {
        name: 'TV Time',
        hint: self ? 'o backup que você guardou' : 'o backup guardado',
      },
      simkl: { name: 'Simkl', hint: 'o ZIP do export' },
      csv: { name: 'Outro CSV', hint: 'uma planilha de qualquer lugar' },
    }) satisfies Record<ImportSource, { name: string; hint: string }>,
  sourcesLabel: 'De onde trazer',
  /** On Avaliar, the folded line over the sources (#1596). */
  fold: 'Trazer de outro site',
  /** On the home, under the sources: the rating mode is the button below. */
  orRate: 'Não usa nenhum desses? Dê nota ao que você já viu.',
  /** On Avaliar, above the grid. */
  orRateBelow: (name: string, self: boolean) =>
    self
      ? 'Não usa nenhum desses? Dê nota abaixo ao que você já viu.'
      : `Não usa nenhum desses? Dê nota abaixo ao que ${name} já viu.`,
  /** Once she has a Nota or an import: one discreet line. */
  line: (name: string, self: boolean) =>
    self
      ? 'Usa outro site de filmes? Dá para trazer o seu histórico de lá.'
      : `${name} usa outro site de filmes? Dá para trazer o histórico de lá.`,
  lineLink: 'Importar',
} as const

// Where each step of the setup guide stands, for the home (`home-parts.tsx`) and Meu gosto (`person.tsx`). Code, not
// a component: it stays out of the component files, as Fast Refresh needs.
//
// The guide shows two steps (#271): Meu gosto, done by `[rating_percentile]
// min_ratings` Notas (#923) or by an import, and the connector. The engine still keeps a third, the import,
// whose "done" already makes Meu gosto done; the screens leave it out.

/** What this file reads of a step (`SetupStepView`) and of the guide. */
type Step<K extends string = string> = {
  readonly step: K
  readonly done: boolean
  readonly skipped: boolean
}
type Setup<K extends string = string> = {
  readonly steps: readonly Step<K>[]
  /** Her Notas, counted as the Escala counts them (#923). */
  readonly ratings: number
}

/** A step the guide shows. */
export type GuideStep = Step<'taste' | 'connector'>

const shown = <K extends string>(step: Step<K>): step is Step<K> & GuideStep =>
  step.step === 'taste' || step.step === 'connector'

/** The steps the guide shows, in order. */
export const guideSteps = <K extends string>(setup: Setup<K>): GuideStep[] =>
  setup.steps.filter(shown)

/** Done wins over skipped: a step she skipped and did anyway is done. */
export const setupState = (step: Step): 'done' | 'skipped' | 'pending' =>
  step.done ? 'done' : step.skipped ? 'skipped' : 'pending'

/** She has a Nota, or an import made Meu gosto done (#1109). */
export const hasNotas = (setup: Setup) =>
  setup.ratings > 0 || setup.steps.some((s) => s.step === 'taste' && s.done)

/** The steps the home shows: the connector waits for her Notas (#1109). */
export const homeSteps = <K extends string>(setup: Setup<K>): GuideStep[] =>
  guideSteps(setup).filter((s) => s.step === 'taste' || hasNotas(setup))

/** Before her first Nota, with Meu gosto pending: show the guide
 * above the shelves (#1109). */
export const isFirstVisit = (setup: Setup) =>
  !hasNotas(setup) &&
  homeSteps(setup).some(
    (s) => s.step === 'taste' && setupState(s) === 'pending',
  )

/** A step she skipped and has not done: Meu gosto resumes it from here
 * once the home has no guide. */
export const isSkipped = (step: Step) => setupState(step) === 'skipped'

const WEEKDAYS = [
  'Domingo',
  'Segunda',
  'Terça',
  'Quarta',
  'Quinta',
  'Sexta',
  'Sábado',
]
const MONTHS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
]

const DAY_MS = 86_400_000

/** The UTC midnight of "2026-11-21"; null when it is not a date. */
const utc = (iso: string) => {
  const [year, month, date] = iso.split('-').map(Number)
  if (!year || !month || !date) return null
  const when = Date.UTC(year, month - 1, date)
  return Number.isNaN(when) ? null : when
}

/** The Sessão's day from today: "Hoje", "Ontem", the weekday alone within
 * the week ("Sexta"), then "Sexta, 21 nov". Without today, the last; the
 * date itself when it is not one. */
const day = (iso: string, today: string | null) => {
  const when = utc(iso)
  if (when === null) return iso
  const now = today === null ? null : utc(today)
  const ago = now === null ? null : Math.round((now - when) / DAY_MS)
  const date = new Date(when)
  const weekday = WEEKDAYS[date.getUTCDay()] ?? ''
  if (ago === 0) return 'Hoje'
  if (ago === 1) return 'Ontem'
  if (ago !== null && ago > 1 && ago < 7) return weekday
  return `${weekday}, ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`
}

/** "Você e Teo", "Você, Teo e Ana". */
const together = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

export const HOME = {
  request: 'Pedir filme',
  ask: {
    title: 'O que vai ser hoje?',
    lead: 'Saem 5 filmes, cada um com o motivo de quem está na sala gostar dele.',
  },
  guide: {
    title: 'Para começar',
    firstPayoff:
      'Você já pode explorar o catálogo. Dê notas a filmes que viu para ajudar o Finder a conhecer seu gosto.',
    state: { done: 'feito', skipped: 'pulado', pending: 'falta fazer' },
    skip: 'Pular',
    skipping: 'Pulando…',
    skipLabel: (name: string) => `Pular: ${name}`,
    resume: 'Retomar',
    close: 'Fechar',
    quick: 'Leva uns 2 minutos.',
    /** The one count and goal every screen says (#923). */
    counter: (n: number, goal: number) => `${Math.min(n, goal)} de ${goal}`,
    counterLabel: (n: number, goal: number) =>
      `${Math.min(n, goal)} de ${goal} Notas`,
    copied: 'Copiado',
    pasteIt: 'Copiado. Cole no Claude, em Conectores.',
    copyAddress: 'Copiar endereço',
    copyFailed: 'Não deu para copiar. Selecione o endereço e copie.',
    steps: {
      taste: {
        name: 'Meu gosto',
        title: 'Meu gosto: dê notas ou importe',
        text: 'Dê nota a filmes que você já viu, ou traga as suas notas do Letterboxd, do Trakt, do IMDb ou do Simkl.',
        rate: 'Dar notas',
        ratingMode: 'Avaliar o que já vi',
        import: 'Importar',
        /** The first visit's step, after her name (#1512). */
        bring: {
          title: BRING_TASTE.title('', true),
          text: BRING_TASTE.text('', true),
        },
      },
      connector: {
        name: 'Conector no Claude',
        title: 'Conector no Claude',
        text: 'Para pedir filme conversando com o Claude, também no celular.',
      },
    } satisfies Record<
      GuideStep['step'],
      { name: string; title: string; text: string; [action: string]: unknown }
    >,
    how: [
      'Abra o claude.ai no navegador (ou o app do computador) e vá em Configurações, Conectores.',
      'Escolha Adicionar conector personalizado e cole o endereço.',
      'Entre com a sua conta Google. Depois o conector aparece também no app do Claude no celular.',
    ],
    auto: 'Este passo se marca sozinho quando o Claude entrar com o seu e-mail.',
  },
  latest: {
    title: 'Última Sessão',
    /** Its title on the night it was opened: nothing to tell yet (#936). */
    tonight: 'Sessão de hoje',
    when: (date: string, today: string | null, names: readonly string[]) =>
      `${day(date, today)} · ${together(names)}`,
    you: 'Você',
    films: 'Filmes da Sessão',
    open: 'Falta contar como foi',
    openText: 'Viram algum? Conte qual e o que cada um achou.',
    feedback: 'Contar como foi',
    chosen: (title: string | null) =>
      title === null ? 'Viram um filme fora do Catálogo' : `Viram ${title}`,
    nothing: 'Não viram nada',
    back: 'Voltar para a Sessão',
    /** The counted Sessão's way to its page (#1459). */
    see: 'Ver a Sessão',
    /** The counted Sessão's lines, one per Presente (#1459). */
    reactions: 'O que cada um achou',
    again: 'Refazer com:',
    againWhat: (names: readonly string[], constraints: readonly string[]) =>
      [together(names), ...constraints].join(', '),
    none: 'Sua primeira Sessão aparece aqui.',
  },
} as const

export const SHELVES = {
  loading: 'Separando os filmes…',
  /** No shelf came because the engine could not
   * rank them now (the log says why). */
  none: 'As Prateleiras não vieram agora. Tente de novo daqui a pouco.',
  /** The way to a shelf's own page (#1479): beside the arrows, and the
   * card the row ends in. */
  seeAll: 'Ver todos',
  seeAllLabel: (title: string) => `Ver todos de ${title}`,
  seeAllCount: (total: number) => `${total} filmes`,
  /** For the screen reader while the row brings more. */
  loadingMore: 'Trazendo mais filmes…',
}

/** The shelf's own page (#1479). */
export const SHELF_PAGE = {
  back: 'Início',
  lead: (total: number) =>
    total === 1
      ? '1 filme, na ordem do seu gosto.'
      : `${total} filmes, na ordem do seu gosto.`,
  grid: (title: string) => `Filmes de ${title}`,
  pages: {
    more: 'Mais filmes',
    loading: 'Trazendo mais filmes…',
    failed: 'Não deu para trazer mais filmes.',
    retry: 'Tentar de novo',
  },
  unknown: {
    title: 'Esta Prateleira não está aqui hoje',
    lead: 'As Prateleiras de Clima mudam com as suas Sessões. As de hoje estão no Início.',
    home: 'Ver as Prateleiras',
  },
}

/** "domingo", "ontem", "sexta, 21 nov": the day inside a sentence, where
 * Portuguese writes it in lower case (#1298). */
const midDay = (date: string, today: string | null) => {
  const said = day(date, today)
  return said.charAt(0).toLowerCase() + said.slice(1)
}

export const STALE_SESSIONS = {
  label: 'Sessões para contar',
  title: (film: string | null, date: string, today: string | null) =>
    `Como foi ${film ?? `a Sessão de ${midDay(date, today)}`}?`,
  text: 'Viram algum filme? Contar ajuda a acertar nas próximas. Se não viram, a Sessão sai, e o gosto que ela gravou fica.',
  feedback: 'Contar como foi',
  nothing: 'Não vimos nada: excluir a Sessão',
  deleting: 'Excluindo…',
  /** Pedir filme's thin line (#1655): Hoje has the cards. */
  line: {
    count: (n: number) => `${n} Sessões para contar.`,
    tell: 'Contar',
    all: 'Ver',
  },
} as const

const CHOSEN = {
  predicted: (rating: string) => `previsto ${rating}`,
  /** Her Nota on the Já vi's scale, said with it (#272). */
  rating: (rating: string) => `deu ${ratingText(rating)}`,
  reaction: { liked: 'gostou', neutral: 'neutro', disliked: 'não gostou' },
  line: (name: string, parts: readonly string[]) =>
    `${name}: ${parts.join(' · ')}`,
} as const
export const reactionLine = (
  name: string,
  reaction: BillboardReaction,
): string =>
  CHOSEN.line(
    name,
    [
      reaction.predicted !== null && CHOSEN.predicted(reaction.predicted),
      reaction.rating !== null && CHOSEN.rating(reaction.rating),
      reaction.reaction !== null && CHOSEN.reaction[reaction.reaction],
    ].filter((part): part is string => typeof part === 'string'),
  )
