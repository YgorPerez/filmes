// A slider or a colour picker changes at every step, and the engine takes 60 writes a minute of a Pessoa: only the value
// she stops at is saved (#3944).

const REST_MS = 400

export const rest = () =>
  new Promise<void>((done) => {
    setTimeout(done, REST_MS)
  })

/** `save`, one at a time and only for a value nothing newer came after. */
export function pacedSave<T>(save: (value: T) => Promise<void>) {
  let latest = 0
  let queue = Promise.resolve()
  return (value: T) => {
    const mine = ++latest
    queue = queue.then(async () => {
      // One of many before the last: it does not wait for its own rest.
      if (mine !== latest) return
      await rest()
      if (mine === latest) await save(value)
    })
  }
}
