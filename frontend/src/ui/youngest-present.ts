// "Por causa de" (#1116): the youngest child among the Presentes a form
// has marked, for the child Restrição's box.

/** A Pessoa the form offers, with her age when she is a child. */
export type ChildPerson = {
  readonly person: string
  readonly name: string
  readonly childAge?: number
  readonly childBirthYear?: number
}

/** The youngest child marked: her age, her name and, when known, the year
 * she was born. */
export type YoungestChild = { age: number; name: string; birthYear?: number }

/** The youngest child among `present` (slugs), with her name; null with
 * none. On a tie, the first offered. */
export function youngestPresent(
  people: readonly ChildPerson[],
  present: readonly string[],
): YoungestChild | null {
  const marked = new Set(present)
  let youngest: YoungestChild | null = null
  for (const p of people)
    if (
      p.childAge !== undefined &&
      marked.has(p.person) &&
      (youngest === null || p.childAge < youngest.age)
    )
      youngest = {
        age: p.childAge,
        name: p.name,
        ...(p.childBirthYear !== undefined && { birthYear: p.childBirthYear }),
      }
  return youngest
}
