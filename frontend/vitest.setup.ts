// What the DOM tests' happy-dom needs to read like the page in a browser.
// The node tests (scripts, lint) load it too, with no DOM: it does nothing
// there.
import { beforeEach } from 'vite-plus/test'

// Nova Sessão saves a real draft in localStorage. Each test starts a fresh
// browser page, so carry no request draft from the preceding test case.
if (typeof localStorage !== 'undefined')
  beforeEach(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('filmes-pedido:')) localStorage.removeItem(key)
  })

// happy-dom loads no image and calls every <img> complete with no width,
// which the covers read as a poster that failed. In a browser the poster
// is still loading: a test fires `load` or `error` on it to say how it
// ended.
if (typeof HTMLImageElement !== 'undefined')
  Object.defineProperty(HTMLImageElement.prototype, 'complete', {
    configurable: true,
    get(this: HTMLImageElement) {
      return this.naturalWidth > 0
    },
  })

// No test uses the network: a connection to the TVs opens and hears nothing.
// One that wants an answer stubs its own.
if (typeof document !== 'undefined')
  globalThis.WebSocket = class extends EventTarget {
    static readonly OPEN = 1
    readonly readyState = 0
    send() {}
    close() {}
  } as unknown as typeof WebSocket

/** The controls a disabled fieldset turns off that say nothing themselves
 * (the ones in its first legend stay on). */
function fieldsetDisabled(form: HTMLFormElement) {
  return [
    ...form.querySelectorAll<HTMLInputElement>('fieldset[disabled] [name]'),
  ].filter(
    (control) =>
      !control.disabled &&
      !control.closest('fieldset[disabled] > legend:first-of-type'),
  )
}

// happy-dom posts the controls of a disabled fieldset; a browser leaves
// them out. The form's data is built with them turned off for the moment.
// Its `requestSubmit()` with no button also gives the form itself as the
// submit event's submitter, which `new FormData(form, submitter)` refuses;
// a browser gives null.
if (typeof HTMLFormElement !== 'undefined') {
  // DOM tests stub the transport before any screen binds its server function.
  await import('./src/ui/mutation.fixture')
  const Base = globalThis.FormData
  globalThis.FormData = class extends Base {
    constructor(form?: HTMLFormElement, submitter?: HTMLElement | null) {
      const off = form ? fieldsetDisabled(form) : []
      for (const control of off) control.disabled = true
      try {
        super(form, submitter === form ? null : submitter)
        // happy-dom does not emit the browser's formdata event.
        if (form)
          form.dispatchEvent(
            Object.assign(new Event('formdata'), { formData: this }),
          )
      } finally {
        for (const control of off) control.disabled = false
      }
    }
  }
}
