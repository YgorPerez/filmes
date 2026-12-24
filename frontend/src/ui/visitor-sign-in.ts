import { createContext, useContext } from 'react'
import { GALLERY_SORTS, VISITOR_SORTS } from '#/content/gallery-search'

// An open page read by a visitor (#2061, map #2059): what would write (a Nota, Quero ver, a new Sessão) is a link to
// Entrar that comes back to the page, and what reads a Pessoa's taste (Nota prevista, Já vi, Dar notas) is not there.
// The open page's frame (`OpenPage`) sets where Entrar comes back to once (`VisitorSignIn`), and each part under it asks (`useVisitorSignIn`):
// Explorar's posters and filters now, Lançamentos' and Hoje's shelves next.

/** `/entrar?voltar=<the page>` (`signInPath`) when a visitor reads the
 * page; null for a Dono. */
export const VisitorSignIn = createContext<string | null>(null)

/** Where an action that writes leads a visitor; null for a Dono. */
export const useVisitorSignIn = () => useContext(VisitorSignIn)

/** The orders a grid offers: a visitor's has no Nota prevista. */
export const useSorts = () =>
  useVisitorSignIn() === null ? GALLERY_SORTS : VISITOR_SORTS
