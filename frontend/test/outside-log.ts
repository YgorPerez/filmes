import { onTestFinished, vi } from 'vite-plus/test'
import { forgetOutsideFailures } from '../server/outside-failure'

/** The lines the server logs of outside services that fail (#3407), from here
 * to the end of the test. A test compares them whole, so nothing but the
 * service, the operation and the kind of failure can be in one. */
export function outsideLog() {
  forgetOutsideFailures()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => {
    warn.mockRestore()
    forgetOutsideFailures()
  })
  return () => warn.mock.calls.map((call) => call.map(String).join(' '))
}
