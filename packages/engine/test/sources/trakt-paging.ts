// Trakt's pages, by its pagination guide (#4779): with no `limit` a list answers a small first page, a higher one than it
// takes is cut to 250 without a word, and the headers count the pages and the items.

const CAP = 250
const UNASKED = 10

export const traktPage = (
  url: URL,
  items: readonly unknown[],
  { count = items.length }: { count?: number } = {},
) => {
  const asked = Number(url.searchParams.get('limit') ?? UNASKED)
  const limit = Math.min(asked, CAP)
  const page = Number(url.searchParams.get('page') ?? 1)
  return Response.json(items.slice((page - 1) * limit, page * limit), {
    headers: {
      'x-pagination-page': String(page),
      'x-pagination-limit': String(limit),
      'x-pagination-page-count': String(Math.ceil(items.length / limit)),
      'x-pagination-item-count': String(count),
    },
  })
}
