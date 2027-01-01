import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import type { PlaybackProfileJson } from '@filmes/engine'
import { reportFailure } from '@filmes/finder/failure-report'
import type { ThemePreference } from '@filmes/finder/viewer-theme'
import {
  audioProfileInput,
  avatarInput,
  titleNamesInput,
} from '#/content/form-fields'
import { ownerQuery } from '#/content/owner'
import {
  audioProfileSubmit,
  avatarSubmit,
  titleNamesSubmit,
} from '#/content/people-mutations'
import { playbackChoices } from '#/content/playback-choices'
import { Button } from './ds/button'
import { FieldLabel } from './ds/chip'
import { rest } from './paced-save'
import { useHydrated } from './post-form'
import { pageOnScreen, queueSave, useSaveStatus } from './preference-saves'
import { forgetOnLeaving, readAgain } from './read-again'
import { NativeSelect, NativeSelectOption } from './shadcn/native-select'

// The form of Reprodução and of Editar perfil (#2961), which saves each choice
// as she makes it.

/** What a form saves, and which form of hers it is: her playback, her theme,
 * her Avatar, or the names of a title she reads. */
type Saves = 'playback' | 'theme' | 'avatar' | 'names'

const submitProfile = (fields: FormData) =>
  audioProfileSubmit('/reproducao/enviar', fields)

const SUBMITS = {
  playback: submitProfile,
  theme: submitProfile,
  avatar: (fields: FormData) => avatarSubmit('/reproducao/avatar', fields),
  names: (fields: FormData) => titleNamesSubmit('/voce/perfil', fields),
}

type Chosen = (
  fields: FormData,
  profile: PlaybackProfileJson,
) => PlaybackProfileJson

/** Without the fields the form does not have, such as the theme, which stay
 * the profile's. */
const sentOf = (choices: object) =>
  Object.fromEntries(
    Object.entries(choices).filter(([, value]) => value !== undefined),
  ) as Partial<PlaybackProfileJson['profile']>

/** The profile with what each form has: its page opens with this while the
 * server may not have it. The form's own options are all it can send. */
const CHOSEN: Record<Saves, Chosen> = {
  playback: (fields, profile) => ({
    ...profile,
    profile: {
      ...profile.profile,
      ...sentOf(playbackChoices(audioProfileInput.read(fields))),
    },
  }),
  theme: (fields, profile) => ({
    ...profile,
    profile: {
      ...profile.profile,
      theme: audioProfileInput.read(fields).theme as ThemePreference,
    },
  }),
  avatar: (fields, profile) => {
    const { avatar } = avatarInput.read(fields)
    const { avatar: _before, ...others } = profile
    return avatar ? { ...others, avatar } : others
  },
  names: (fields, profile) => {
    const { main, second } = titleNamesInput.read(fields)
    return {
      ...profile,
      titleNames: { main, second } as NonNullable<
        PlaybackProfileJson['titleNames']
      >,
    }
  },
}

async function submitPreference(saves: Saves, fields: FormData) {
  const result = await SUBMITS[saves](fields)
  return /[?&]feito=/u.test(result.to ?? '')
}

/** Saves `fields`; false when it was not saved. What the site keeps of her is
 * dropped, to be read again. */
async function savePreference(
  router: ReturnType<typeof useRouter>,
  saves: Saves,
  fields: FormData,
) {
  try {
    if (!(await submitPreference(saves, fields))) return false
    router.clearCache()
    const { queryClient } = router.options.context
    queryClient.removeQueries({ queryKey: ownerQuery.queryKey })
    void queryClient.invalidateQueries({ refetchType: 'none' })
    return true
  } catch (error) {
    // The form says that it was not saved, with a way to try again.
    reportFailure({ operation: 'action', error })
    return false
  }
}

/** Capture after React has written the ordered languages and preset fields.
 * A slow response must never overwrite a more recent choice. */
function usePreferenceSave(saves: Saves, person: string) {
  const router = useRouter()
  const form = useRef<HTMLFormElement>(null)
  const [revision, setRevision] = useState(0)
  const moving = useRef(false)
  const watching = useRef(false)
  const status = useSaveStatus({ form: saves, person })
  /** `slides`: more values may follow this one at once, and only the one she
   * stops at is saved. */
  function changed(slides = false) {
    moving.current = slides
    setRevision((n) => n + 1)
  }
  useEffect(() => {
    if (!revision || !form.current) return
    const fields = new FormData(form.current)
    const slides = moving.current
    // As it is before the save goes: the answer may find her elsewhere.
    const page = pageOnScreen(router)
    if (page && !watching.current) {
      watching.current = true
      forgetOnLeaving(router, page)
    }
    queueSave(
      { form: saves, person },
      page,
      (profile) => CHOSEN[saves](fields, profile),
      async (isLatest) => {
        if (slides) await rest()
        if (!isLatest()) return null
        const saved = await savePreference(router, saves, fields)
        // Behind the answer, which does not wait for it (#4814).
        if (saved && page && isLatest()) void readAgain(router, page)
        return saved
      },
    )
  }, [saves, person, revision, router])
  return { form, changed, status }
}

/** One choice of the form, saved when she makes it. */
export function PreferenceSelect({
  name,
  label,
  options,
  defaultValue,
}: {
  name: string
  label: string
  options: readonly (readonly [string, string])[]
  defaultValue: string
}) {
  return (
    <FieldLabel label={label}>
      <NativeSelect name={name} defaultValue={defaultValue}>
        {options.map(([value, text]) => (
          <NativeSelectOption key={value} value={value}>
            {text}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </FieldLabel>
  )
}

export function PreferencesForm({
  person,
  saves = 'playback',
  label,
  children,
}: {
  person: string
  saves?: Saves
  label: string
  /** `failure`: the last save failed, and the way to try again, for a sheet
   * that covers the form's own. */
  children: (changed: () => void, failure: ReactNode) => ReactNode
}) {
  const { form, changed, status } = usePreferenceSave(saves, person)
  const failure = status === 'failed' && (
    <div role="alert" className="flex flex-wrap items-center gap-2">
      Não foi possível salvar. Confira a conexão.
      <Button type="button" onClick={() => changed()}>
        Tentar novamente
      </Button>
    </div>
  )
  return (
    <form
      ref={form}
      inert={!useHydrated()}
      aria-label={label}
      className="flex flex-col gap-3.5"
      onChange={({ target }) =>
        changed(
          target instanceof HTMLInputElement &&
            ['range', 'color'].includes(target.type),
        )
      }
    >
      <input type="hidden" name="pessoa" value={person} />
      {children(changed, failure)}
      {status && (
        <div className="sticky bottom-4 z-10 rounded-lg border border-line bg-raised p-4">
          {failure || (
            <p role="status">
              {status === 'saving'
                ? 'Salvando…'
                : saves === 'avatar'
                  ? 'Avatar salvo.'
                  : 'Preferências salvas.'}
            </p>
          )}
        </div>
      )}
    </form>
  )
}
