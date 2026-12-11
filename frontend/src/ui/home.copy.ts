import type { ImportSource } from '#/content/imports-search'
import type { GuideStep } from './setup-steps'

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
export const day = (iso: string, today: string | null) => {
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
  /** With tonight's Sessão on the page (#1417). */
  requestAnother: 'Pedir outra lista',
  ask: {
    title: 'O que vai ser hoje?',
    lead: 'Saem 5 filmes, cada um com o motivo de quem está na sala gostar dele.',
  },
  guide: {
    title: 'Para começar',
    firstPayoff:
      'Comece pelos filmes que você já viu: com as suas notas, cada filme que o filmes sugerir vem com o seu motivo.',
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
          title: 'Traga o seu gosto',
          text: 'Traga as notas e os filmes que você já viu de outro site: cada um entra direto no seu gosto.',
          sources: {
            letterboxd: {
              name: 'Letterboxd',
              hint: 'o perfil ou o ZIP do export',
            },
            trakt: { name: 'Trakt', hint: 'a conta, o perfil ou o ZIP' },
            imdb: { name: 'IMDb', hint: 'o CSV das suas notas' },
            netflix: {
              name: 'Netflix',
              hint: 'o histórico de um perfil',
            },
            tvtime: { name: 'TV Time', hint: 'o backup que você guardou' },
            simkl: { name: 'Simkl', hint: 'o ZIP do export' },
            csv: { name: 'Outro CSV', hint: 'uma planilha de qualquer lugar' },
          } satisfies Record<ImportSource, { name: string; hint: string }>,
          sourcesLabel: 'De onde trazer',
          orRate: 'Não usa nenhum desses? Dê nota ao que você já viu.',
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
