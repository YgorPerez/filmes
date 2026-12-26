import type { Meta } from './link-preview'

// The `head` of the open pages (#1995, map #1993): one function shared by every page out of the search engines, and
// one for a page whose loader built its link preview (`meta`), so each route costs the entry chunk every page loads a
// name, not a copy, and the preview's work stays in the loader's split code.

/** The `<meta>` that keeps a page out of the search engines. */
const NOINDEX = { name: 'robots', content: 'noindex' } as const

/** The `head` of a page out of the search engines. */
export const noindexHead = () => ({ meta: [NOINDEX] })

/** The same, in the answer's headers. */
export const noindexHeaders = () => ({ 'X-Robots-Tag': 'noindex' })

/** What a loader that built its page's preview (`meta`) gives its `head`. */
type PreviewData = { readonly loaderData?: { readonly meta?: readonly Meta[] } }

/** The `head` of a page whose loader built its preview: the work stays in
 * the loader's chunk, out of the entry every page loads (#1995). */
export const previewHead = ({ loaderData }: PreviewData) => ({
  meta: [...(loaderData?.meta ?? [])],
})

/** `previewHead` for a page out of the search engines, also on its 404. */
export const noindexPreviewHead = ({ loaderData }: PreviewData) => ({
  meta: [NOINDEX, ...(loaderData?.meta ?? [])],
})
