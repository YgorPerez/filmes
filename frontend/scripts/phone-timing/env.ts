// Loaded first: the launches read these as they are imported.
import { resolve } from 'node:path'
const at = process.argv.indexOf('--out')
export const OUT = resolve(
  at > 0 ? process.argv[at + 1]! : 'phone-timing.jsonl',
)
process.env.E2E_FLOW_OUT = OUT
process.env.E2E_SEARCH_OUT = OUT
process.env.E2E_LISTS_OUT = OUT
process.env.E2E_LISTS_SHORT = '1'
