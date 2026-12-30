// Ends once the machine stayed at or under 25% for 10 s.
import { cpus } from 'node:os'
const read = () =>
  cpus().reduce(
    (s, { times: t }) => [
      s[0] + t.idle,
      s[1] + t.idle + t.user + t.sys + t.irq + t.nice,
    ],
    [0, 0],
  )
let calm = 0,
  a = read()
while (calm < 5) {
  await new Promise((r) => setTimeout(r, 2000))
  const b = read()
  calm = 1 - (b[0] - a[0]) / (b[1] - a[1]) <= 0.25 ? calm + 1 : 0
  a = b
}
