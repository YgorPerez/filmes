// UI tests control the mutation boundary. The individual test supplies its
// own in-memory reply and can inspect the fields and abort signal.
import { vi } from 'vite-plus/test'

const network = globalThis.fetch

vi.mock('#/content/mutation-call', async (original) => ({
  ...(await original<typeof import('#/content/mutation-call')>()),
  submit:
    () =>
    async (
      action: string,
      fields: FormData,
      options?: { signal?: AbortSignal },
    ) => {
      if (globalThis.fetch === network) throw new Error('Missing mutation stub')
      const response = await fetch(action, {
        method: 'POST',
        body: fields,
        ...options,
      })
      if (!response.ok || response.status === 204)
        return { status: response.status }
      return answer(await response.json())
    },
}))

function answer(value: unknown) {
  if (value && typeof value === 'object' && 'to' in value) return value
  return { value }
}
