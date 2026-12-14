import { AppLink } from './ds/button'
import { deleteAccount } from '#/content/account-deletion'
import { MutationForm, PostAnswers, ValidatedForm } from './post-form'
import { useId, type ReactNode } from 'react'
import type { AccountDeletion, RestoreReport } from '@filmes/engine'
import {
  ACCOUNT_DELETION_PAGE,
  type AccountDeletionError,
} from '#/content/account-deletion-address'
import { myTastePath } from '#/content/my-taste-tabs'
import { longDate } from './dates'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { Screen } from './ds/screen'
import { YOU_BACK } from './navigation'
import { Panel } from './ds/panel'
import { Alert, PlainNotice } from './ds/status'
import { restoreSubmit } from '#/content/imports-mutations'
import { RESTORE_PATH, type RestoreRefusal } from '#/content/my-data-restore'
import { FilePicker } from './ds/file-picker'
import { MY_DATA_RESTORE } from './account-labels'
import { BusyLabel } from './ds/busy-label'
import { MY_DATA_ZIP } from '#/content/paths'

// "Excluir minha conta" (#606), in the words of research #590.

const ACCOUNT_DELETION = {
  title: 'Excluir minha conta',
  link: 'Excluir minha conta',
  /** Its slip's stub on Meu gosto's Conta (#926). */
  zone: 'Zona de perigo',
  linkLead:
    'Apaga sua conta e seu gosto, sem volta. Antes de apagar, a página diz o que sai e o que fica por um tempo.',
  goesNow: 'Isto apaga agora, sem volta:',
  goes: [
    'sua conta e o login com o Google;',
    'seu gosto: Notas, Já vistos, Vetos, Declarados, diário, listas, curtidas, comentários e quem você segue;',
    'as Pessoas que só você cuida e as Sessões que só você vê;',
    'a conexão com o Trakt.',
  ],
  keptPeople: (names: string) => `As Pessoas que só você cuida: ${names}.`,
  others:
    'Nas Sessões de outras pessoas, você aparece como "Pessoa excluída", sem suas reações e votos.',
  staysTitle: 'O que fica por um tempo:',
  backupsLabel: 'Cópias de segurança:',
  backups: (date: string) =>
    ` ficam até ${date}. Só servem para pôr o site de volta se ele quebrar, e aí sua conta é apagada de novo antes de o site voltar.`,
  externalLabel: 'Cópia fora do site:',
  external: ' apagada na madrugada seguinte.',
  notOursTitle: 'O que não depende de nós:',
  trakt:
    'o que já foi enviado ao seu Trakt fica na sua conta de lá; apague em trakt.tv se quiser.',
  again:
    'Se entrar de novo com o mesmo Google, você começa uma conta nova, vazia.',
  confirm: (handle: string) => `Para confirmar, digite ${handle}`,
  submit: 'Excluir minha conta',
  cancel: 'Cancelar',
  errors: {
    handle: 'O que você digitou não é o seu nome de usuário. Nada foi apagado.',
    indisponivel:
      'Este servidor ainda não exclui contas. Nada foi apagado; tente de novo mais tarde.',
    falha:
      'Não deu para excluir a conta. Nada foi apagado; tente de novo daqui a pouco.',
  },
  unavailable:
    'Este servidor ainda não exclui contas: os dados ainda moram no histórico do git. Tente de novo depois da mudança para o banco.',
} as const

// "Baixar meus dados" on Meu gosto (#605, LGPD art. 18).
const MY_DATA = {
  title: 'Seus dados',
  lead: 'Um ZIP com tudo o que a sua Conta guarda: as suas Pessoas, com os episódios vistos e os Favoritos, as Sessões que você vê, as suas Casas, os seus aparelhos e o que você escreveu. O site monta o arquivo na hora e não guarda cópia.',
  download: 'Baixar meus dados',
} as const

// "Excluir minha conta" (#606, research #590): what goes at once, what
// stays for a while (the backups, with the date), what is not ours (Trakt),
// and her handle typed to confirm. Success logs her out.

const panel = 'flex flex-col gap-sm'
const list = 'flex list-disc flex-col gap-xs pl-xl'

// Each wrong confirmation starts over, even when the URL already says
// erro=handle. Wait for navigation to finish before restoring the viewport.
function afterConfirmation(to: string, form: HTMLFormElement) {
  if (to !== `${ACCOUNT_DELETION_PAGE}?erro=handle`) return false
  return () => {
    form.reset()
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
}

/** The confirmation page; `deletion` null when this server cannot delete
 * a Conta (the git store). */
export function AccountDeletionScreen({
  deletion,
  error,
}: {
  deletion: AccountDeletion | null
  error?: AccountDeletionError
}) {
  const errorId = useId()
  return (
    <Screen title={ACCOUNT_DELETION.title} back={YOU_BACK}>
      {deletion === null ? (
        <Alert>{ACCOUNT_DELETION.unavailable}</Alert>
      ) : (
        <>
          <section className={panel}>
            <p className="font-semibold">{ACCOUNT_DELETION.goesNow}</p>
            <ul className={list}>
              {ACCOUNT_DELETION.goes.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {deletion.people.length > 0 && (
              <p>{ACCOUNT_DELETION.keptPeople(deletion.people.join(', '))}</p>
            )}
            <p>{ACCOUNT_DELETION.others}</p>
          </section>
          <section className={panel}>
            <p className="font-semibold">{ACCOUNT_DELETION.staysTitle}</p>
            <ul className={list}>
              <li>
                <strong>{ACCOUNT_DELETION.backupsLabel}</strong>
                {ACCOUNT_DELETION.backups(longDate(deletion.backupsUntil))}
              </li>
              <li>
                <strong>{ACCOUNT_DELETION.externalLabel}</strong>
                {ACCOUNT_DELETION.external}
              </li>
            </ul>
          </section>
          <section className={panel}>
            <p className="font-semibold">{ACCOUNT_DELETION.notOursTitle}</p>
            <ul className={list}>
              <li>{ACCOUNT_DELETION.trakt}</li>
            </ul>
            <p>{ACCOUNT_DELETION.again}</p>
          </section>
          <PostAnswers onAnswer={afterConfirmation}>
            <MutationForm
              submit={(_, form) => {
                const confirm = form.get('confirmar')
                return deleteAccount({
                  data: { confirm: typeof confirm === 'string' ? confirm : '' },
                })
              }}
              className="flex flex-col gap-lg"
            >
              <FieldLabel
                label={ACCOUNT_DELETION.confirm(deletion.handle)}
                error={
                  error === undefined
                    ? undefined
                    : { id: errorId, text: ACCOUNT_DELETION.errors[error] }
                }
              >
                <input
                  name="confirmar"
                  required
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className={FIELD}
                  aria-invalid={error === 'handle'}
                  aria-describedby={error === undefined ? undefined : errorId}
                />
              </FieldLabel>
              <div className="flex flex-wrap gap-sm">
                <button
                  type="submit"
                  className={buttonClass({ variant: 'danger' })}
                >
                  <Icon name="trash" size={20} />
                  {ACCOUNT_DELETION.submit}
                </button>
                <AppLink
                  href={myTastePath('conta')}
                  className={buttonClass({ variant: 'secondary' })}
                >
                  {ACCOUNT_DELETION.cancel}
                </AppLink>
              </div>
            </MutationForm>
          </PostAnswers>
        </>
      )}
    </Screen>
  )
}

/** Meu gosto's way to the page: the last slip of its Conta, set apart
 * from the rest by a wider space (#926). */
export function DeleteAccountLink({ href }: { href: string }) {
  return (
    <div className="mt-2xl">
      <Panel
        id="excluir-conta"
        title={ACCOUNT_DELETION.zone}
        lead={ACCOUNT_DELETION.linkLead}
      >
        <AppLink
          href={href}
          className={buttonClass({
            variant: 'danger',
            className: 'self-start',
          })}
        >
          <Icon name="trash" size={20} />
          {ACCOUNT_DELETION.link}
        </AppLink>
      </Panel>
    </div>
  )
}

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

/** Meu gosto's "Baixar meus dados" (#605): the ZIP of her Conta, which
 * `/meus-dados.zip` builds on the spot; `children` go under it (the
 * restore, #642). */
export function MyDataDownload({ children }: { children?: ReactNode }) {
  return (
    <Panel id="meus-dados" title={MY_DATA.title} lead={MY_DATA.lead}>
      <div className="flex flex-wrap items-center gap-xs">
        <AppLink
          href={MY_DATA_ZIP}
          download
          className={buttonClass({ variant: 'secondary' })}
        >
          {MY_DATA.download}
        </AppLink>
      </div>
      {children}
    </Panel>
  )
}
