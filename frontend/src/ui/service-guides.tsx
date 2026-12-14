import { AppLink } from '#/ui/app-link'
import { FoldRow } from './kit/fold-row'
import { PERSON_IMPORTS } from './imports.copy'

// How to get the file of each site the Importar reads (IMDb, Simkl,
// Netflix, TV Time): on a Pessoa's import page and on the guest's "Traga
// o seu gosto" of the Link da Sessão (#1490).

/** How to get each site's file, one folded list per site; its first step
 * links to the site's data page (TV Time, closed, has none). `open`: the
 * site a card of the Guia de início named, open from the start (#1512). */
export function ServiceGuides({ open }: { open?: string } = {}) {
  const { other } = PERSON_IMPORTS
  return (
    <ul className="flex flex-col">
      {other.services.map(({ service, href, steps }, index) => (
        <li key={service}>
          <FoldRow
            summary={other.how(service)}
            rule={index > 0}
            open={service === open}
          >
            <ol className="flex list-decimal flex-col gap-2xs pl-3xl text-evidence">
              {steps.map((step, index) => (
                <li key={step}>
                  {index === 0 && href !== null ? (
                    <AppLink
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-3"
                    >
                      {step}
                    </AppLink>
                  ) : (
                    step
                  )}
                </li>
              ))}
            </ol>
          </FoldRow>
        </li>
      ))}
    </ul>
  )
}
