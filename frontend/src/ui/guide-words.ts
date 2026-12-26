import type { ImportSource } from '#/content/gallery-search'
import type { GuideStep } from './session-actions'

// The words of the setup guide (`home-guide.tsx`) and of the import it offers. Apart from Início's
// (`session-actions.ts`), which loads the guide only before her first Nota.

// "Traga o seu gosto" (#1512) and, for another Pessoa, "Traga o gosto de João" (#1538): every source the import
// reads.

export const BRING_TASTE = {
  title: (name: string, self: boolean) =>
    self ? 'Traga o seu gosto' : `Traga o gosto de ${name}`,
  text: (name: string, self: boolean) =>
    self
      ? 'Traga as notas e o que você já viu de outro site: tudo entra direto no seu gosto.'
      : `Traga as notas e o que ${name} já viu de outro site: tudo entra direto no gosto de ${name}.`,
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
  /** On Avaliar, the link to the import page and its sources (#2970). */
  link: 'Trazer de outro site',
  /** On the home, under the sources: the rating mode is the button below. */
  orRate: 'Não usa nenhum desses? Dê nota ao que você já viu.',
} as const

export const GUIDE = {
  title: 'Para começar',
  firstPayoff:
    'Você já pode explorar o catálogo. Dê notas ao que já viu para ajudar o Finder a conhecer seu gosto.',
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
      text: 'Dê nota ao que você já viu, ou traga as suas notas do Letterboxd, do Trakt, do IMDb ou do Simkl.',
      rate: 'Dar notas',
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
      text: 'Para perguntar o que assistir ao Claude, numa conversa, também no celular.',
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
} as const
