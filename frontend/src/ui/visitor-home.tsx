import type { HomeShelves } from '#/platform/sessions'
import { AppLink } from './ds/button'
import { buttonClass, PAGE_ACTION } from './ds/button-class'
import { Shelves } from './home'
import { useVisitorSignIn } from './visitor-sign-in'

// Hoje for a visitor (#2063, map #2059): what the Finder does, with Entrar, which comes back here (`OpenPage`), then
// Nos cinemas and the Catálogo's most voted films by genre, drawn as Hoje draws a Dono's Prateleiras (`Shelves`) with
// the Catálogo's data alone. Each poster opens the film's page, open to her too. Its own chunk: a Dono's Hoje never
// loads it.

const VISITOR_HOME = {
  title: 'Entre e o Finder escolhe o filme da noite para o seu grupo',
  lead: 'Enquanto isso, veja o que está nos cinemas e os filmes mais votados de cada gênero.',
  signIn: 'Entrar',
}

/** Hoje for a visitor: the invitation, then the Catálogo's rows. */
export function VisitorHome({ shelves }: { shelves: HomeShelves }) {
  const signIn = useVisitorSignIn() ?? '/entrar'
  return (
    <main className="mx-auto flex w-full max-w-page min-w-0 flex-col gap-section overflow-x-clip bg-canvas px-gutter pt-6 font-ui text-fg min-[900px]:max-w-wide min-[900px]:pt-10">
      <section aria-labelledby="convite" className="flex flex-col gap-4">
        <h1
          id="convite"
          className="text-display text-balance font-stretch-condensed min-[900px]:text-display-wide"
        >
          {VISITOR_HOME.title}
        </h1>
        <p className="text-body-m text-pretty text-fg-2">{VISITOR_HOME.lead}</p>
        <AppLink
          href={signIn}
          className={buttonClass({
            variant: 'primary',
            size: 'lg',
            className: PAGE_ACTION,
          })}
        >
          {VISITOR_HOME.signIn}
        </AppLink>
      </section>
      <Shelves shelves={shelves} />
    </main>
  )
}
