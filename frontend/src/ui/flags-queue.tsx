import { moderationActionSubmit } from '#/content/social-mutations'
import { AppLink } from '#/ui/app-link'
import type { FlagView } from '@filmes/engine'
import {
  FLAG_REASON_LABELS,
  MODERATION_ACTION,
  profilePath,
} from '#/content/moderation-form'
import { shortDate } from './dates'
import { buttonClass } from './ds/button-class'
import { ValidatedForm } from './post-form'
import { Alert, Section } from './person-parts'
import { MODERATION, targetLabel } from './moderation.copy'
import { BusyLabel } from './ds/busy-label'

// Denúncias, in Operações (#604, map #459): the open ones, oldest first,
// each with the item, who reported, the reason and the text, and the
// admin's three answers. A Denúncia of a Perfil has no separate Ocultar:
// hiding the Perfil is hiding the item.

type Answer = 'ocultar' | 'manter' | 'ocultar-perfil'

const ANSWERS: readonly Answer[] = ['ocultar', 'ocultar-perfil', 'manter']

const LABELS: Readonly<Record<Answer, string>> = {
  ocultar: MODERATION.queue.hide,
  'ocultar-perfil': MODERATION.queue.hideProfile,
  manter: MODERATION.queue.keep,
}

const isProfile = (flag: FlagView) => flag.target.startsWith('profile:')

/** One answer to the Denúncia, its own form. */
function AnswerPost({ flag, answer }: { flag: FlagView; answer: Answer }) {
  return (
    <ValidatedForm
      submit={moderationActionSubmit}
      values={{ acao: answer, denuncia: flag.id, voltar: '/operacoes' }}
      action={MODERATION_ACTION}
    >
      {(busy) => (
        <>
          <button
            type="submit"
            className={buttonClass({
              variant: answer === 'manter' ? 'secondary' : 'secondary',
            })}
            disabled={busy}
          >
            <BusyLabel
              busy={busy}
              label={LABELS[answer]}
              pending={MODERATION.queue.sending}
            />
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

function FlagItem({ flag }: { flag: FlagView }) {
  const label = targetLabel(flag.target, flag.ownerName)
  const answers = ANSWERS.filter((a) => !(a === 'ocultar' && isProfile(flag)))
  return (
    <li
      aria-label={label}
      className="flex flex-col gap-sm rounded-field border border-rule p-lg"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-sm">
        {isProfile(flag) ? (
          <AppLink
            href={profilePath(flag.owner)}
            className="font-semibold underline"
          >
            {label}
          </AppLink>
        ) : (
          <span className="font-semibold">{label}</span>
        )}
        <span className="text-meta text-ink-2">
          {MODERATION.queue.by(flag.reporterName, shortDate(flag.on))}
        </span>
      </div>
      <p>
        <span className="font-semibold">{FLAG_REASON_LABELS[flag.reason]}</span>
        {flag.text !== '' && (
          <span className="text-ink-2"> · “{flag.text}”</span>
        )}
      </p>
      <div className="flex flex-wrap gap-sm">
        {answers.map((answer) => (
          <AnswerPost key={answer} flag={flag} answer={answer} />
        ))}
      </div>
    </li>
  )
}

/** The admins' queue; null `flags` when the engine could not say. */
export function FlagsQueue({ flags }: { flags: readonly FlagView[] | null }) {
  const { queue } = MODERATION
  return (
    <Section id="denuncias" title={queue.title} lead={queue.lead}>
      {flags === null ? (
        <Alert>{queue.unavailable}</Alert>
      ) : flags.length === 0 ? (
        <p className="text-ink-2">{queue.none}</p>
      ) : (
        <ul className="flex flex-col gap-md">
          {flags.map((flag) => (
            <FlagItem key={flag.id} flag={flag} />
          ))}
        </ul>
      )}
    </Section>
  )
}
