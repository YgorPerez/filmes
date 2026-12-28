// The output of as-device.mjs without what is new at each start: ids, codes, times and ports.
import { readFileSync } from 'node:fs'
const text = readFileSync(process.argv[2], 'utf8').replaceAll('\r', '')
process.stdout.write(
  text
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<time>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>')
    .replace(/codigo=[\w-]+/g, 'codigo=<code>')
    .replace(/"ms":\d+/g, '"ms":<ms>')
    .replace(/\b\d+ ms\b/g, '<ms> ms'),
)
