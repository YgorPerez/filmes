// The browsers signed in to a Casa without a Conta (#1845), in memory: how
// many there may be, and which one leaves for the next. Server only.

/** Lets one more browser into `household`: past `each`, that Casa's oldest
 * leaves; past `all`, the oldest of the Casa that has the most. */
export function makeRoom(
  sessions: Map<string, { readonly access: { readonly household: string } }>,
  household: string,
  { each, all }: { each: number; all: number },
) {
  const byCasa = Map.groupBy(
    sessions.keys(),
    (id) => sessions.get(id)!.access.household,
  )
  const own = byCasa.get(household) ?? []
  if (own.length >= each) sessions.delete(own[0]!)
  if (sessions.size < all) return
  const most = [...byCasa.values()].reduce((a, b) =>
    b.length > a.length ? b : a,
  )
  sessions.delete(most[0]!)
}
