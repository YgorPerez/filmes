import type { RestoreReport } from '@filmes/engine'
import { MY_TASTE } from '#/content/paths'
import { RESTORE_PATH, type RestoreRefusal } from '#/content/my-data-restore'
import { buttonVariants } from './kit/button-variants'
import { FilePicker } from './kit/file-picker'
import { PostForm } from './kit/post-form'
import { Alert, Notice } from './kit/status'
import { MY_DATA_RESTORE } from './my-data-restore.copy'

// "Restaurar de um pacote" (#642), under "Baixar meus dados": the upload,
// then what it would bring (nothing is written yet), then the confirm.

/** The order the preview lists what comes in. */
const KINDS = [
  'seen',
  'imports',
  'stated',
  'watchlist',
  'vetoes',
  'adjustments',
  'groupPicks',
  'programs',
  'episodes',
  'favorites',
] as const

const sum = (counts: RestoreReport['added']) =>
  KINDS.reduce((total, kind) => total + counts[kind], 0)

/** What the package would bring, and the confirm. */
function Preview({ token, report }: { token: string; report: RestoreReport }) {
  const copy = MY_DATA_RESTORE
  const added = KINDS.filter((kind) => report.added[kind] > 0)
  const kept = sum(report.kept)
  const ignored = copy.ignored(
    report.ignored.sessions,
    report.ignored.people +
      report.ignored.social +
      report.ignored.households +
      report.ignored.devices,
  )
  return (
    <PostForm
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
          {ignored && <p className="text-ink-2">{ignored}</p>}
          <input type="hidden" name="acao" value="confirmar" />
          <input type="hidden" name="restaurar" value={token} />
          <div className="flex flex-wrap items-center gap-xs">
            {added.length > 0 && (
              <button
                type="submit"
                disabled={busy}
                className={buttonVariants({ variant: 'commit' })}
              >
                {busy ? copy.restoring : copy.confirm}
              </button>
            )}
            <a
              href={`${MY_TASTE}#meus-dados`}
              className={buttonVariants({ variant: 'link' })}
            >
              {copy.cancel}
            </a>
          </div>
        </>
      )}
    </PostForm>
  )
}

/** The ZIP to send. */
function Upload({ refusal }: { refusal?: RestoreRefusal }) {
  const copy = MY_DATA_RESTORE
  return (
    <PostForm
      action={RESTORE_PATH}
      label={copy.title}
      upload
      className="flex flex-col gap-sm"
    >
      {(busy) => (
        <>
          <input type="hidden" name="acao" value="previa" />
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
            className={buttonVariants({
              variant: 'option',
              className: 'self-start',
            })}
          >
            {busy ? copy.reading : copy.preview}
          </button>
        </>
      )}
    </PostForm>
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
    <div className="flex flex-col gap-sm border-t border-dashed border-rule pt-lg">
      <h3 className="font-display text-step-title-small">{copy.title}</h3>
      <p className="text-ink-2">{copy.lead}</p>
      {done && <Notice>{copy.done}</Notice>}
      {refusal === 'expirou' && <Alert>{copy.refusals.expirou}</Alert>}
      {token !== undefined && preview !== null ? (
        <Preview token={token} report={preview} />
      ) : (
        <Upload refusal={refusal === 'expirou' ? undefined : refusal} />
      )}
    </div>
  )
}
