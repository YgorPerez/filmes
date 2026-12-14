import { profileSwitchSubmit } from '#/content/social-mutations'
import { showWatchedSubmit } from '#/content/social-mutations'
import { MutationForm } from '#/ui/post-form'
import { AppLink } from '#/ui/app-link'
import { MY_LISTS } from '#/content/list-form'
import type { ProfileNotice } from '#/content/profile'
import { buttonClass } from './ds/button-class'
import { useMutationSubmit } from './mutation-submit'
import { Alert, PlainNotice, PostFailed } from './ds/status'
import { Panel } from './ds/panel'
import { PROFILE_SWITCH } from './profile.copy'
import { SHOW_WATCHED } from './watched-films.copy'

// Meu gosto's "Perfil público" (#594, map #459): her Perfil is open unless
// she closes it here, and "Ver meu Perfil" opens it as anyone sees it. The
// switch is a button in a plain form (`POST /perfil/publico`), so it works
// before the JavaScript; it comes back to the Conta tab with `?perfil=` and
// says what happened. With the JavaScript it posts by `fetch` and flips as
// she taps, until the page's answer says how it stands (#1041). Under it,
// "Mostrar a quem me segue tudo que eu vi" (#1681, map #1676), the same
// kind of form to `/perfil/viu`: on, her Perfil and her followers' Feed
// show every film she watched; off, only the Diário and the Listas.

export function ProfileSwitch({
  handle,
  open,
  showWatched = true,
  notice,
}: {
  handle: string
  open: boolean
  /** Whether her followers see everything she watched (#1681). */
  showWatched?: boolean
  notice?: ProfileNotice
}) {
  const text = PROFILE_SWITCH
  const publicForm = useMutationSubmit()
  const watchedForm = useMutationSubmit()
  // While the post runs, the switch already shows where it goes.
  const shown = publicForm.busy === null ? open : !open
  return (
    <Panel
      id="perfil"
      title={text.title}
      aside={shown ? text.on : text.off}
      lead={text.lead}
    >
      {notice === 'falha' ? (
        <Alert>{text.notices.falha}</Alert>
      ) : notice === 'mostra' || notice === 'esconde' ? (
        <PlainNotice>{SHOW_WATCHED.notices[notice]}</PlainNotice>
      ) : (
        notice && <PlainNotice>{text.notices[notice]}</PlainNotice>
      )}
      <SwitchForm
        action="/perfil/publico"
        name="publico"
        on={open}
        form={publicForm}
        label={text.switchLabel}
      />
      <div className="flex flex-col gap-1">
        <SwitchForm
          action="/perfil/viu"
          name="mostrar"
          on={showWatched}
          form={watchedForm}
          label={SHOW_WATCHED.label}
        />
        <p className="text-body-m text-fg-2">{SHOW_WATCHED.lead}</p>
      </div>
      <div className="flex flex-wrap items-center gap-md">
        <AppLink
          href={`/u/${handle}`}
          className={buttonClass({ variant: 'quiet' })}
        >
          {text.see}
        </AppLink>
        <AppLink href={MY_LISTS} className={buttonClass({ variant: 'quiet' })}>
          {text.lists}
        </AppLink>
      </div>
    </Panel>
  )
}

/** One switch: a button in a plain form that posts the other value of
 * `name` (`sim` or `nao`). */
function SwitchForm({
  action,
  name,
  on,
  form,
  label,
}: {
  action: string
  name: string
  on: boolean
  form: ReturnType<typeof useMutationSubmit>
  label: string
}) {
  const shown = form.busy === null ? on : !on
  return (
    <MutationForm
      submit={name === 'publico' ? profileSwitchSubmit : showWatchedSubmit}
      values={{ [name]: on ? 'nao' : 'sim' }}
      action={action}
      onSubmit={form.onSubmit}
    >
      <PostFailed failed={form.failed} />

      <button
        type="submit"
        role="switch"
        aria-checked={shown}
        aria-busy={form.busy !== null || undefined}
        className={buttonClass({
          variant: 'secondary',
          className: 'py-2 text-left',
        })}
      >
        <span
          aria-hidden
          className={`relative inline-block h-[22px] w-[38px] shrink-0 rounded-pill border-(length:--border-width-stroke) transition-colors duration-(--duration-state) ${shown ? 'border-ink bg-ink' : 'border-rule bg-surface-2'}`}
        >
          <span
            className={`absolute top-[2px] size-[14px] rounded-pill transition-[left] duration-(--duration-state) ${shown ? 'left-[19px] bg-surface' : 'left-[2px] bg-ink-2'}`}
          />
        </span>
        {label}
      </button>
    </MutationForm>
  )
}
