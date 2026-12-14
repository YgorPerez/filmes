export const SESSION_SHEET = {
  /** Over each Presente's tab: what the app knows of each one. */
  people: 'Fatos de cada um',
  /** The name of one Presente's list of lines, for a screen reader. */
  why: 'Por que',
  /** The tabs' name, for a screen reader. */
  tabs: 'De quem',
  /** A Presente with no Fato about the film. */
  noFact: (name: string) => `${name}: sem fato sobre este filme`,
  /** A Presente's tab with nothing to say: no line, no Nota prevista. */
  nothing: 'Nada a dizer sobre este filme ainda.',
} as const

// The Link da Sessão's words: the Dono's share button on the Session's
// page and the Presente's pages (#180, #275). The Presente has no login
// and may not know the app: no jargon on her side.

/** "Bruno" when the link knows who opened the Session, else "quem te
 * mandou o link". */
const who = (owner: string | null) => owner ?? 'quem te mandou o link'

export const PARTICIPATION = {
  share: 'Link para os Presentes',
  /** What Compartilhar sends with the link (#655). */
  shareTitle: 'Filme de hoje',
  shareText: 'Vem escolher o filme de hoje:',
  /** The link's tab and its preview in a chat. */
  preview: (owner: string | null, names: readonly string[]) => ({
    title: owner
      ? `${owner} chamou você pra escolher o filme`
      : 'Escolha o filme da noite',
    description: `Escolha o filme com ${listed(names)}. Sem login: é só tocar no seu nome.`,
  }),
  /** Before the day, which the screen sets on one line (#1359). */
  invited: (owner: string | null) =>
    owner
      ? `${owner} chamou você pra escolher o filme · `
      : 'Escolha o filme da noite · ',
  pick: 'Quem é você?',
  opened: 'abriu a Sessão',
  noLogin: 'Não precisa de conta. Toque no seu nome para votar.',
  unavailable: {
    broken: 'Esse link não abre',
    brokenLead:
      'O link pode ter vindo cortado ou ser de outra Sessão. Peça um novo pra quem te mandou.',
    closed: 'Essa Sessão já fechou',
    deleted: 'Esta Sessão foi excluída',
    deletedLead: 'O link deixou de aceitar votos e respostas.',
    /** What the night ended with: the chosen film, when the Feedback
     * named one. */
    closedLead: (chosen: string | null) =>
      chosen
        ? `Vocês viram ${chosen}. A votação acabou; na próxima, peça o link novo pra quem te mandou.`
        : 'A Sessão terminou sem filme escolhido, e a votação acabou. Na próxima, peça o link novo pra quem te mandou.',
  },
  unknownPerson: 'Esse nome não está nesta Sessão. Toque no seu nome abaixo.',
  as: 'Você entrou como',
  notYou: 'Não é você?',
  /** The opener's way back, in place of "Não é você?" (#376). */
  toCartaz: 'Voltar ao Cartaz',
  films: 'Filmes da Sessão',
  /** The count is the list shown; an Indicação (#506) adds to what the
   * filmes picked, and says so (#939). */
  lead: (n: number, nominated = 0) =>
    nominated > 0
      ? `Os ${n} filmes da noite: ${n - nominated === 1 ? '1 recomendado' : `${n - nominated} recomendados`} e ${nominated === 1 ? '1 indicado' : `${nominated} indicados`} por quem está na Sessão.`
      : n === 1
        ? 'O filme recomendado pra noite.'
        : `Os ${n} filmes recomendados pra noite, do primeiro ao último da ordem.`,
  /** To a child (#1222): what to do, in her words, no "ordem". */
  childLead: (n: number) =>
    n === 1
      ? 'O filme de hoje. Toque em Votar e diga se quer ver.'
      : `Os ${n} filmes de hoje. Toque em Votar e diga quais você quer ver.`,
  empty: 'A Sessão ainda não tem filmes.',
  vote: 'Votar nos filmes',
  /** Films that came in after her Votos: an extra she may skip, never a
   * new to-do (#939). */
  voteNew: (n: number) =>
    n === 1 ? 'Votar no que chegou' : `Votar nos ${n} que chegaram`,
  /** After her Votos, what she may still do, rows of one weight (#1355). */
  optional: 'Se quiser',
  questionsTitle: 'Quer ajudar a acertar da próxima?',
  /** A Dona decides for herself: no one else to name (#1214). */
  questionsLead: (owner: string | null, dona = false) =>
    dona
      ? 'Perguntas rápidas sobre filmes que você já viu.'
      : `Perguntas rápidas sobre filmes que você já viu. ${owner ?? 'Quem abriu a Sessão'} decide se elas entram no seu gosto.`,
  mine: (vote: 'yes' | 'no') =>
    vote === 'yes' ? 'Você topou' : 'Você recusou',
  /** A film that came in after her Votos, on a list where she voted the
   * rest: a quiet tag on its row (#1413); the "Se quiser" row to vote on
   * it says the rest, once (#1457). */
  arrived: 'novo',
  /** What her não and her "vi" took out, each said apart (#1288). */
  leftNo: (titles: readonly string[]) =>
    `${titles.length === 1 ? 'Saiu' : 'Saíram'} da noite pelo seu não: ${titles.join(', ')}.`,
  leftSeen: (titles: readonly string[]) =>
    `${titles.length === 1 ? 'Saiu' : 'Saíram'} da noite porque você já viu: ${titles.join(', ')}.`,
  /** The IMDb chip, with its votes as the Cartaz's (#1288). */
  imdb: (rating: string, votes: string) => `${rating} IMDb · ${votes} votos`,
  who,
} as const

/** "Chamar" on the Cartaz (#396, #1509): the Dono's words, the code's page
 * read by the room. */
export const SESSION_QR = {
  /** The head's one way in (#1509): it opens the QR, the code and
   * Compartilhar. */
  call: 'Chamar',
  title: 'Entrem pelo celular',
  lead: 'Aponte a câmera para o código: cada um toca no seu nome e vota nos filmes.',
  image: 'QR code do link para os Presentes',
  close: 'Fechar',
  /** Under the QR (#646): where to type the code, on a TV browser or a
   * phone without a camera. */
  codeLead: (where: string) => `Sem câmera? Abra ${where} e digite o código:`,
  code: 'Código da Sessão',
} as const

/** "Bruno, Iara e Quim". */
function listed(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`
}

// The Presentes' names in one line, beside their avatars (`session-parts.tsx`).
// Code, not a component: it stays out of the component files, as Fast
// Refresh needs.

/** "Bruno, Vera, Teo". */
export const names = (people: readonly { readonly name: string }[]) =>
  people.map((p) => p.name).join(', ')
