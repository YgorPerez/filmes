// The shapes a page takes while it opens (#995, #2148), shared by the web's
// PageSkeleton and the app's loading screen, so both draw the same page.
// Its own module so the web entry chunk loads only these words.

/** The screens a page can look like while it opens. */
export type PageShape =
  /** Início: on the web the question and the latest Sessão, in the app the shelves. */
  | 'home'
  /** A list of films, Sessions or people: the title and the rows. */
  | 'list'
  /** The Galeria, Explorar, the Lançamentos: the title, a band and a poster grid. */
  | 'grid'
  /** A film or a show: the poster beside the title, the notes, the text. */
  | 'film'
  /** A Pessoa, a Perfil, Meu gosto: the name, the counts, the sections. */
  | 'person'
  /** The Estatísticas, the Retrospectiva: the title, the tabs, the
   * counts and the charts. */
  | 'stats'
  /** Anything else: the title and paragraphs. */
  | 'text'

/** The hidden line that says the page is opening. */
export const OPENING = 'Abrindo a página'
