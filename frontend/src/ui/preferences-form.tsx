import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { reportFailure } from '@filmes/finder/failure-report'
import { ownerQuery } from '#/content/owner'
import {
  audioProfileSubmit,
  avatarSubmit,
  titleNamesSubmit,
} from '#/content/people-mutations'
import { Button } from './ds/button'
import { FieldLabel } from './ds/chip'
import { rest } from './paced-save'
import { useHydrated } from './post-form'
import { pageOnScreen, saveStarted, useFormDrawn } from './preference-saves'
import { forgetOnLeaving, readAgain } from './read-again'
import { NativeSelect, NativeSelectOption } from './shadcn/native-select'

// The form of Reprodução and of Editar perfil (#2961), which saves each choice
// as she makes it.

/** What a form saves: her playback and her theme, her Avatar, or the names of a
 * title she reads. */
type Saves = 'playback' | 'avatar' | 'names'

const SUBMITS = {
  playback: (fields: FormData) =>
    audioProfileSubmit('/reproducao/enviar', fields),
  avatar: (fields: FormData) => avatarSubmit('/reproducao/avatar', fields),
  names: (fields: FormData) => titleNamesSubmit('/voce/perfil', fields),
}

async function submitPreference(saves: Saves, fields: FormData) {
  const result = await SUBMITS[saves](fields)
  return /[?&]feito=/u.test(result.to ?? '')
}

/** Saves `fields`; false when it was not saved. What the site shows of her is
 * read again behind the answer, which does not wait for it (#4814): `reread`
 * reads the page of the form. */
async function savePreference(
  router: ReturnType<typeof useRouter>,
  saves: Saves,
  fields: FormData,
  reread: () => void,
) {
  try {
    if (!(await submitPreference(saves, fields))) return false
    router.clearCache()
    const { queryClient } = router.options.context
    queryClient.removeQueries({ queryKey: ownerQuery.queryKey })
    void queryClient.invalidateQueries({ refetchType: 'none' })
    reread()
    return true
  } catch (error) {
    // The form says that it was not saved, with a way to try again.
    reportFailure({ operation: 'action', error })
    return false
  }
}

/** Capture after React has written the ordered languages and preset fields.
 * A slow response must never overwrite a more recent choice. */
function usePreferenceSave(saves: Saves, name: string) {
  const router = useRouter()
  const form = useRef<HTMLFormElement>(null)
  const pending = useRef<Promise<void> | null>(null)
  const latest = useRef(0)
  const [revision, setRevision] = useState(0)
  const moving = useRef(false)
  const [status, setStatus] = useState<'saving' | 'saved' | 'failed'>()
  /** `slides`: more values may follow this one at once, and only the one she
   * stops at is saved. */
  function changed(slides = false) {
    moving.current = slides
    setStatus('saving')
    setRevision((n) => n + 1)
  }
  useEffect(() => {
    if (!revision || !form.current) return
    latest.current = revision
    const fields = new FormData(form.current)
    const slides = moving.current
    const isLatest = () => revision === latest.current
    // As it is before the save goes: the answer may find her elsewhere.
    const page = pageOnScreen(router)
    const keep = page && forgetOnLeaving(router, page)
    async function reread() {
      if (!page || !isLatest() || !(await readAgain(router, page))) return
      keep?.()
      // Back on the page before the answer, the form there is another.
      if (!form.current) startAnew()
    }
    pending.current = (pending.current ?? Promise.resolve()).then(async () => {
      if (isLatest() && slides) await rest()
      if (!isLatest()) return
      const saved = await savePreference(
        router,
        saves,
        fields,
        () => void reread(),
      )
      if (isLatest()) setStatus(saved ? 'saved' : 'failed')
    })
    const startAnew = saveStarted(page, name, pending.current)
  }, [saves, name, revision, router])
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

type PreferencesFormProps = {
  person: string
  saves?: Saves
  label: string
  /** `failure`: the last save failed, and the way to try again, for a sheet
   * that covers the form's own. */
  children: (changed: () => void, failure: ReactNode) => ReactNode
}

export function PreferencesForm(props: PreferencesFormProps) {
  const name = JSON.stringify([props.person, props.label])
  return <OpenForm key={useFormDrawn(name)} name={name} {...props} />
}

function OpenForm({
  person,
  saves = 'playback',
  label,
  children,
  name,
}: PreferencesFormProps & { name: string }) {
  const { form, changed, status } = usePreferenceSave(saves, name)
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
