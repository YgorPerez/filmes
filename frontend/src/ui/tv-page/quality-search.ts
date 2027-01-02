// What the search for a quality she picked went through on the receiver (#4669):
// "Continua tentando o idioma que pediu até esgotar as opções". It has no eight
// of the automatic list (#4783). Each file has its turn once in a try, and a try
// that ends by time leaves the rest for the next one, which begins with them.

/** The answers that say something of the file, and not of the moment. */
const ENDS = ['no_source', 'file_restricted', 'voice_unavailable']
/** Whether a file that the server refused with `reason` may open later. */
export const passes = (reason: string) => !ENDS.includes(reason)

export class QualitySearch {
  /** What was picked: another pick is another search. */
  readonly of: string
  constructor(of = '') {
    this.of = of
  }
  /** The files that had their turn, in this try or in one before. */
  private readonly tried = new Set<string>()
  /** The ones of this try that may open later: slow, or lost with the service or
   * the connection. */
  private aside = new Set<string>()
  /** The same, of the tries before. */
  private before = new Set<string>()
  /** The last try ended with files left. */
  unfinished = false

  had(file: string, passing = false) {
    if (!file) return
    this.tried.add(file)
    this.before.delete(file)
    if (passing) this.aside.add(file)
    else this.aside.delete(file)
  }
  /** The debrid downloads it: it had no turn yet. */
  waits(file = '') {
    this.tried.delete(file)
    this.aside.delete(file)
  }
  known = () => [...this.tried]
  /** Whether `file` may open later; none when it had no turn here. */
  mayOpen = (file = '') =>
    this.tried.has(file)
      ? this.aside.has(file) || this.before.has(file)
      : undefined

  /** She tries again. */
  again() {
    this.before = new Set([...this.before, ...this.aside])
    this.aside = new Set()
  }
  /** With no other file left, the ones an earlier try set aside have one more
   * turn. */
  back() {
    const files = [...this.before]
    this.before.clear()
    for (const file of files) this.tried.delete(file)
    return files
  }
}
