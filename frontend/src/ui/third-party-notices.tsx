import { NOTICES } from 'virtual:third-party-notices'
import type { Notice } from '../../scripts/third-party-notices'
import { CREDITS_PATH } from '#/content/paths'
import { AppLink } from './ds/button'
import { TextColumn } from './legal-page'

// `/creditos/bibliotecas` (#2591): the libraries the player loads only when a file needs them, each with its license
// text word for word, as the build found it in the installed package (`scripts/third-party-notices.ts`). A binary
// built from LGPL code links to its exact source and build recipe. Reached from `/creditos`, so the way back goes there.

const PAGE = {
  title: 'Bibliotecas de terceiros',
  lead: 'O player carrega estas bibliotecas só quando um arquivo precisa delas. Cada uma vem com a licença dela, na íntegra.',
  libraries: 'Bibliotecas',
  source: 'Código-fonte',
  license: 'Licença',
  includes: 'Inclui',
  build: 'Como o binário foi feito',
  lgpl: 'Este binário usa código sob a LGPL. Você pode baixar o código-fonte exato e a receita pelos links acima, alterá-lo e montar o seu.',
} as const

const BACK = { href: CREDITS_PATH, label: 'Créditos' }

const LINK =
  'tap-target text-fg-2 underline underline-offset-2 hover:text-fg break-words'

function Texts({ notice }: { notice: Notice }) {
  return notice.texts.map(({ title, text }) => (
    <details key={title} className="flex flex-col gap-xs">
      <summary className="min-h-touch cursor-pointer content-center text-fg-2">
        {PAGE.license}: {title}
      </summary>
      <pre className="max-h-[60vh] overflow-auto rounded-sm bg-rule/30 p-md text-source whitespace-pre-wrap">
        {text}
      </pre>
    </details>
  ))
}

function Entry({ notice, nested }: { notice: Notice; nested?: boolean }) {
  const Heading = nested ? 'h3' : 'h2'
  return (
    <li className="flex flex-col gap-1.5 border-t border-line pt-4">
      <Heading className={nested ? 'text-title-s' : 'text-title-m'}>
        {notice.name}
        {notice.version && <span className="text-fg-2"> {notice.version}</span>}
      </Heading>
      {notice.use && <p className="text-pretty text-fg-2">{notice.use}</p>}
      <p className="text-fg-2">
        {notice.license} ·{' '}
        <AppLink href={notice.source} className={LINK}>
          {PAGE.source}
        </AppLink>
      </p>
      {notice.build && (
        <>
          <p className="text-fg-2">{PAGE.build}:</p>
          <ul className="flex flex-col">
            {notice.build.map(({ label, url }) => (
              <li key={url}>
                <AppLink href={url} className={LINK}>
                  {label}
                </AppLink>
              </li>
            ))}
          </ul>
          {notice.license.includes('LGPL') && (
            <p className="text-pretty text-fg-2">{PAGE.lgpl}</p>
          )}
        </>
      )}
      <Texts notice={notice} />
      {notice.includes.length > 0 && (
        <ul
          aria-label={`${PAGE.includes}: ${notice.name}`}
          className="flex flex-col gap-lg pl-lg"
        >
          {notice.includes.map((part) => (
            <Entry key={part.name} notice={part} nested />
          ))}
        </ul>
      )}
    </li>
  )
}

/** The page itself, the column under the bar. */
export function ThirdPartyNotices() {
  return (
    <TextColumn
      title={PAGE.title}
      lead={PAGE.lead}
      back={BACK}
      className="gap-6"
    >
      <ul aria-label={PAGE.libraries} className="flex flex-col gap-4">
        {NOTICES.map((notice) => (
          <Entry key={notice.name} notice={notice} />
        ))}
      </ul>
    </TextColumn>
  )
}
