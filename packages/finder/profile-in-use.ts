/** Whose profile the screens are in, for the page that edits `personal`: only
 * hers may approve by itself (`AccountGuard.kt`). The picker leads to the
 * page of whoever is tapped, so from it nobody is in use (#3199). */
export function profileInUse({
  personal,
  menu,
}: {
  personal?: string
  menu?: { back?: { chooser: { person: string } } }
}) {
  const person = menu?.back?.chooser.person
  return person === personal ? person : undefined
}
