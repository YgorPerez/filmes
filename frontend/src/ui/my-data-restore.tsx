import { restoreSubmit } from '#/content/imports-mutations'
import { AppLink } from '#/ui/app-link'
import type { RestoreReport } from '@filmes/engine'
import { myTastePath } from '#/content/my-taste-tabs'
import { RESTORE_PATH, type RestoreRefusal } from '#/content/my-data-restore'
import { buttonClass } from './ds/button-class'
import { FilePicker } from './ds/file-picker'
import { ValidatedForm } from './post-form'
import { Alert, PlainNotice } from './ds/status'
import { MY_DATA_RESTORE } from './my-data-restore.copy'
import { BusyLabel } from './ds/busy-label'

// "Restaurar de um pacote" (#642), under "Baixar meus dados": the upload,
// then what it would bring (nothing is written yet), then the confirm.

/** The order the preview lists what comes in. */
const KINDS = [
  'seen',
  'imports',
  'stated',
  'watchlist',
  'vetoes',
  'links',
  'groupPicks',
  'programs',
  'episodes',
  'favorites',
] as const

const sum = (counts: RestoreReport['added']) =>
  KINDS.reduce((total, kind) => total + counts[kind], 0)

/** What stays out of the package, one line per kind with why (#926). */
const ignoredLines = ({
  sessions,
  people,
  diary,
  lists,
  social,
  households,
  devices,
}: RestoreReport['ignored']) => {
  const { ignored } = MY_DATA_RESTORE
  return [
    sessions > 0 ? ignored.sessions(sessions) : null,
    diary + lists > 0 ? ignored.mine(diary, lists) : null,
    people > 0 ? ignored.people(people) : null,
    social > 0 ? ignored.social(social) : null,
    households > 0 ? ignored.households(households) : null,
    devices > 0 ? ignored.devices(devices) : null,
  ].filter((line) => line !== null)
}

type PreviewProps = { token: string; report: RestoreReport }

/** What the package would bring, and the confirm. */
function Preview({ token, report }: PreviewProps) {
  const copy = MY_DATA_RESTORE
  const added = KINDS.filter((kind) => report.added[kind] > 0)
  const kept = sum(report.kept)
  const ignored = ignoredLines(report.ignored)
  return (
    <ValidatedForm
      submit={restoreSubmit}
      values={{ acao: 'confirmar', restaurar: token }}
      action={RESTORE_PATH}
      label={copy.previewTitle}
      className="flex flex-col gap-sm"
    >
      {(busy) => (
        <>
          <h3 className="font-display text-step-title-small">
            {copy.previewTitle}
          </h3>
          {!report.sameAccount && <p>{copy.fromOther(report.from)}</p>}
          {added.length > 0 ? (
            <ul className="list-disc pl-lg">
              {added.map((kind) => (
                <li key={kind}>{copy.counts[kind](report.added[kind])}</li>
              ))}
            </ul>
          ) : (
            <p>{copy.nothing}</p>
          )}
          {kept > 0 && <p className="text-ink-2">{copy.kept(kept)}</p>}
          {ignored.length > 0 && <Ignored lines={ignored} />}

          <div className="flex flex-wrap items-center gap-xs">
            {added.length > 0 && (
              <button
                type="submit"
                disabled={busy}
                className={buttonClass({ variant: 'secondary' })}
              >
                <BusyLabel
                  busy={busy}
                  label={copy.confirm}
                  pending={copy.restoring}
                />
              </button>
            )}
            <AppLink
              href={myTastePath('dados', 'meus-dados')}
              className={buttonClass({ variant: 'quiet' })}
            >
              {copy.cancel}
            </AppLink>
          </div>
        </>
      )}
    </ValidatedForm>
  )
}

/** What the package has that does not come back. */
function Ignored({ lines }: { lines: readonly string[] }) {
  return (
    <div className="flex flex-col gap-2xs text-ink-2">
      <p id="restauro-fora" className="font-semibold">
        {MY_DATA_RESTORE.ignored.title}
      </p>
      <ul aria-labelledby="restauro-fora" className="list-disc pl-lg">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  )
}

/** The ZIP to send. */
function Upload({ refusal }: { refusal?: RestoreRefusal }) {
  const copy = MY_DATA_RESTORE
  return (
    <ValidatedForm
      submit={restoreSubmit}
      values={{ acao: 'previa' }}
      action={RESTORE_PATH}
      label={copy.title}
      upload
      className="flex flex-col gap-sm"
    >
      {(busy) => (
        <>
          <FilePicker
            name="pacote"
            label={copy.file.label}
            accept=".zip,application/zip"
            extensions={['.zip']}
            wrongType={copy.file.wrongType}
            copy={copy.file.copy}
            error={refusal && copy.refusals[refusal]}
          />
          <button
            type="submit"
            disabled={busy}
            className={buttonClass({
              variant: 'secondary',
              className: 'self-start',
            })}
          >
            <BusyLabel
              busy={busy}
              label={copy.preview}
              pending={copy.reading}
            />
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

/** "Restaurar de um pacote": the preview of `token` when there is one,
 * else the upload, with what the last post did. */
export function RestorePackage({
  token,
  preview,
  done = false,
  refusal,
}: {
  token?: string
  /** What the package under `token` would bring; null once it is gone. */
  preview: RestoreReport | null
  done?: boolean
  refusal?: RestoreRefusal
}) {
  const copy = MY_DATA_RESTORE
  return (
    <div className="flex flex-col gap-sm border-t border-rule pt-lg">
      <h3 className="font-display text-step-title-small">{copy.title}</h3>
      <p className="text-ink-2">{copy.lead}</p>
      {done && <PlainNotice>{copy.done}</PlainNotice>}
      {refusal === 'expirou' && <Alert>{copy.refusals.expirou}</Alert>}
      {token !== undefined && preview !== null ? (
        <Preview token={token} report={preview} />
      ) : (
        <Upload refusal={refusal === 'expirou' ? undefined : refusal} />
      )}
    </div>
  )
}
