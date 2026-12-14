import type { QueryClient } from '@tanstack/react-query'
import { useHydrated, useRouter } from '@tanstack/react-router'
import { useRef, useState, type FormEvent, useEffect } from 'react'
import { ownerQuery } from '#/content/owner'

export { useHydrated }

export type Submit = (address: string, form: FormData) => Promise<object>

// A screen can own its busy state and answer handler, while the form
// supplies the operation. External submit buttons pass it directly.
export const submissions = new WeakMap<HTMLFormElement, Submit>()

/** What `onAnswer` says of an answer: true when it took care of it (a
 * refusal shown in place), false to let the page go there, or what to do
 * once the page got there and loaded. */
export type Answered = boolean | (() => void)

/** Whether `to` opens the very matches on screen: the same routes with
 * the same params and loader deps, so only what no loader reads changed. */
function sameMatches(
  router: NonNullable<ReturnType<typeof useRouter>>,
  to: string,
): boolean {
  try {
    const url = new URL(to, window.location.origin)
    const next = router
      .matchRoutes(url.pathname, router.options.parseSearch(url.search))
      .map((match) => match.id)
    const now = router.state.matches.map((match) => match.id)
    return next.length === now.length && next.every((id, i) => id === now[i])
  } catch {
    return false
  }
}

async function navigateAfterMutation(
  router: ReturnType<typeof useRouter>,
  to: string,
) {
  const stays =
    new URL(to, window.location.origin).pathname ===
    router.state.location.pathname
  // The post may have changed any page the router or the Query client
  // keeps from before (#995): they are read again as they open, and the
  // Dono too (a new name).
  router.clearCache()
  // A router without the app's context (a piece's test) has no client.
  const context: { queryClient?: QueryClient } | undefined =
    router.options.context
  context?.queryClient?.removeQueries({ queryKey: ownerQuery.queryKey })
  void context?.queryClient?.invalidateQueries({ refetchType: 'none' })
  if (stays && sameMatches(router, to)) {
    // The page keeps its data's matches (only a notice changes in the
    // address): read them again first, the post still running, then go
    // to `to`, so the notice comes with what the post changed and never
    // sits beside the page from before (#1041).
    await router.invalidate({ sync: true })
    await router.navigate({ href: to, resetScroll: false })
  } else {
    await router.navigate({ href: to, resetScroll: false })
    // The post changed what the page shows, and a route that stays (only
    // its query changes) keeps its loader's data: load it again, the post
    // still running until it is in.
    if (stays) await router.invalidate({ sync: true })
  }
}

/** `onSubmit` for a `<form method="post">`; `busy`, the `name` of the
 * button whose post is running (`''` for one without a name), null when
 * none is; and `failed`, true when the last post got no answer to go by:
 * the page then says so (`PostFailed`) instead of sending it again. A
 * second submit while one runs is dropped. `onAnswer` sees the `to` (and
 * the form posted) first (`Answered`). */
export function useMutationSubmit(
  onAnswer?: (to: string, form: HTMLFormElement) => Answered,
) {
  const router = useRouter({ warn: false })
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const running = useRef(false)

  const go = async (to: string, form: HTMLFormElement) => {
    const answered = onAnswer?.(to, form) ?? false
    if (answered === true) return
    // The one-time Stremio link must reach the browser fragment before
    // the new page reads and clears it.
    if (!router || to.includes('#stremio-link='))
      return window.location.assign(to)
    await navigateAfterMutation(router, to)
    const loaded = router.state.matches.every(
      (match) => match.status !== 'error',
    )
    if (loaded && typeof answered === 'function') answered()
  }

  /** Posts `form` by `fetch`, as if `submitter` pressed: for a button
   * outside its form (the `form` attribute), which has no submit event of
   * its own to take. */
  const send = (
    form: HTMLFormElement,
    submitter: HTMLElement | null,
    submit = submissions.get(form),
  ) => {
    if (!submit) throw new Error('Missing submission')
    if (running.current) return
    running.current = true
    setBusy(submitter?.getAttribute('name') ?? '')
    setFailed(false)
    void submit(form.action, new FormData(form, submitter))
      .then((result) => {
        if ('to' in result && typeof result.to === 'string' && result.to)
          return go(result.to, form)
        setFailed(true)
      })
      .catch(() => setFailed(true))
      .finally(() => {
        running.current = false
        setBusy(null)
      })
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    send(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter)
  }

  return { onSubmit, send, busy, failed }
}

/** `onSubmit` for a `<form method="get">` to a page of the app (the
 * Catálogo search): with the router, the page goes to the form's URL
 * without reloading, keeping the scroll; before it, the browser does. */
export function useGetForm() {
  const router = useRouter({ warn: false })
  return (event: FormEvent<HTMLFormElement>) => {
    if (!router) return
    event.preventDefault()
    const form = event.currentTarget
    const query = new URLSearchParams()
    for (const [name, value] of new FormData(form))
      if (typeof value === 'string') query.append(name, value)
    void router.navigate({
      href: `${new URL(form.action).pathname}?${query}`,
      resetScroll: false,
    })
  }
}

// What a screen says about a form it posted by `fetch` (#240): the page
// stays where the Dono was, so the notice or the alert the answer brought
// scrolls into view once the page has it, even when it says what it said
// before, and a form that went through is emptied, as the reload emptied
// it (a file picked, a name typed). A refusal keeps the form as the Dono
// left it.

/** `feedback`, the box of the notice or alert, and `onAnswer`, for
 * `useMutationSubmit`: it lets the page go to the answer, and scrolls the box
 * into view once the page loaded it. */
export function usePostedFeedback() {
  const feedback = useRef<HTMLDivElement>(null)
  const [answers, setAnswers] = useState(0)
  useEffect(() => {
    if (answers > 0) feedback.current?.scrollIntoView({ block: 'nearest' })
  }, [answers])
  const onAnswer = (to: string, form: HTMLFormElement) => {
    if (!new URL(to, window.location.origin).searchParams.has('erro'))
      form.reset()
    return () => setAnswers((n) => n + 1)
  }
  return { feedback, onAnswer }
}

// A refusal a form posted by `fetch` came back with (#235), shown in place
// over the form as the Dono left it, and scrolled into view. The page's
// own (`?erro=` of a plain POST) is where it starts.

/** Reads the refusal of an answer's `to`: its `?erro=` when `isRefusal`
 * says it is one (and `to` is `path`, when given), null otherwise. */
export const refusalOn =
  <R extends string>(
    isRefusal: (value: unknown) => value is R,
    path?: string,
  ) =>
  (to: URL): R | null => {
    const why = to.searchParams.get('erro')
    return (path === undefined || to.pathname === path) && isRefusal(why)
      ? why
      : null
  }

/** `refused`: the refusal to show, from the page's URL first, then from
 * the last answer. `onAnswer` is `useMutationSubmit`'s: true when `to` is a
 * refusal (`readRefusal` gives it, `refusalOn` makes one), which then
 * shows here and in no new page; anything else clears it. `alert` goes on
 * the alert's box; `refusals`, how many came back by `fetch`. */
export function useRefusalInPlace<R extends string>(
  initial: R | undefined,
  readRefusal: (to: URL) => R | null,
) {
  const [refused, setRefused] = useState(initial)
  const [refusals, setRefusals] = useState(0)
  const alert = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (refusals > 0) alert.current?.scrollIntoView({ block: 'center' })
  }, [refusals])
  const onAnswer = (to: string) => {
    const why = readRefusal(new URL(to, window.location.origin))
    setRefused(why ?? undefined)
    if (why === null) return false
    setRefusals((n) => n + 1)
    return true
  }
  return { refused, refusals, alert, onAnswer }
}
