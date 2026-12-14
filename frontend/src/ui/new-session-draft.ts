import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { draftOf } from '#/content/session-request'
import { useHydrated } from './kit/mutation-submit'
import type { StepScreenId } from './request-step-lines'
import {
  clearRequestDraft,
  controlsOf,
  mergeRequestDraft,
  parseRequestDraft,
  requestDraftAt,
  requestDraftRevision,
  restoreControls,
  saveRequestDraft,
  subscribeRequestDraft,
} from './request-draft'

const FORM = 'form[action="/sessoes/nova/enviar"]'

const formInPage = () => document.querySelector<HTMLFormElement>(FORM)

/** What the page opened with, that decides what the saved draft does. */
type Opened = {
  owner: string | undefined
  /** Clear the saved draft (`?limpar=sim`). */
  clearDraft: boolean
  /** A Casa or Repetir shortcut replaces the saved draft. */
  replaceDraft: boolean
  /** The form the page came filled with (a note, a shortcut). */
  filled: boolean
  similar?: string
  withPeople?: string
}

/** The Pedir filme draft saved in this browser (#1690): the one the page
 * restores, with the films and people a shortcut added. A draft that does
 * not parse is no draft. */
export function useSavedRequestDraft(opened: Opened) {
  const { owner, clearDraft, replaceDraft, filled, similar, withPeople } =
    opened
  const revision = useSyncExternalStore(
    subscribeRequestDraft,
    requestDraftRevision,
    () => -1,
  )
  const text = useMemo(() => requestDraftAt(owner, revision), [owner, revision])
  const saved = useMemo(
    () =>
      clearDraft || replaceDraft || filled ? null : parseRequestDraft(text),
    [clearDraft, filled, replaceDraft, text],
  )
  const merged = useMemo(
    () =>
      saved ? mergeRequestDraft(saved, { similar, people: withPeople }) : null,
    [saved, similar, withPeople],
  )
  const restored = useMemo(() => {
    if (!merged) return null
    const data = new FormData()
    for (const control of merged.controls)
      if (control.checked !== false) data.append(control.name, control.value)
    return { fields: draftOf(data), reading: null }
  }, [merged])
  return { saved, merged, restored }
}

/** Puts the saved draft into the form once it is in the page, or clears,
 * replaces or starts it as the page opened; `restoring` is up while the
 * fields are set back, and `initialized` once the form may save. */
export function useRequestDraftRestore(
  opened: Opened & {
    ready: boolean
    saved: ReturnType<typeof useSavedRequestDraft>['saved']
    merged: ReturnType<typeof useSavedRequestDraft>['merged']
    step: StepScreenId | undefined
    screen: StepScreenId
  },
) {
  const {
    owner,
    clearDraft,
    replaceDraft,
    filled,
    similar,
    withPeople,
    ready,
    saved,
    merged,
    step,
    screen,
  } = opened
  const hydrated = useHydrated()
  const restoring = useRef(false)
  const initialized = useRef(false)
  const started = useRef(false)
  const applied = useRef(false)
  useEffect(() => {
    if (started.current || !hydrated || !owner || !ready) return
    started.current = true
    const form = formInPage()
    if (!form) return
    if (clearDraft) {
      clearRequestDraft(owner)
      window.history.replaceState(null, '', '/sessoes/nova')
    } else if (replaceDraft) {
      clearRequestDraft(owner)
      saveRequestDraft(owner, { controls: controlsOf(form), step: screen })
    } else if (filled) {
      // A note (`?nota=`) is the form she just posted, shown as it came
      // back; the saved draft changes only when she edits it (#1690), so
      // an old note in the history does not wipe a newer one.
    } else if (saved) {
      return
    } else if (similar || withPeople) {
      saveRequestDraft(owner, { controls: controlsOf(form), step: screen })
    }
    initialized.current = true
  }, [
    clearDraft,
    filled,
    hydrated,
    owner,
    ready,
    replaceDraft,
    saved,
    screen,
    similar,
    withPeople,
  ])
  useEffect(() => {
    if (!merged || !owner || applied.current) return
    const form = formInPage()
    if (!form) return
    applied.current = true
    restoring.current = true
    restoreControls(form, merged.controls)
    restoring.current = false
    saveRequestDraft(owner, { ...merged, step: step ?? merged.step })
    initialized.current = true
  }, [merged, owner, step])
  return { restoring, initialized }
}
