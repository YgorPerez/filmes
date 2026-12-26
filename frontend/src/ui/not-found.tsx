import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Page } from './lost-page'

export { ProfileRefused as default, refusedLine } from './profile-refused'

// The 404 of whoever is signed in, always inside the app shell, so its texts stay out of the entry. The visitor's is
// `VisitorNotFound` (`outside-shell.tsx`).

const LOST = {
  page: {
    title: 'Não achamos esta página',
    lead: 'O endereço pode ter mudado, ou o link veio cortado.',
    home: 'Ir para o início',
    sessions: 'Ver Sessões',
  },
  session: {
    title: 'Não achamos esta Sessão',
    lead: 'Ela pode ter sido excluída, ou o endereço veio cortado. As outras continuam em Sessões.',
    home: 'Ir para o início',
    sessions: 'Ver todas as Sessões',
  },
  /** A Casa the Dono is not in looks the same as one that does not exist
   * (#485): the page never says which. */
  household: {
    title: 'Não achamos esta Casa',
    lead: 'Ela pode ter sido excluída, você pode não estar nela, ou o endereço veio cortado.',
    home: 'Ir para o início',
    sessions: 'Ver as Casas',
  },
} as const

/** The 404 inside the app shell, only the page (#268): the
 * one velvet "Ir para o início", and Ver Sessões. A Sessão that
 * does not exist (`what="session"`) says so; a Casa she is not in
 * (`what="household"`) too, with Ver as Casas. */
export function NotFound({ what = 'page' }: { what?: keyof typeof LOST }) {
  const copy = LOST[what]
  return (
    <Page title={copy.title} lead={copy.lead}>
      <AppLink href="/" className={buttonClass()}>
        {copy.home}
      </AppLink>
      <AppLink
        href={what === 'household' ? '/casas' : '/sessoes'}
        className={buttonClass({ variant: 'secondary' })}
      >
        {copy.sessions}
      </AppLink>
    </Page>
  )
}
