// A stand-in for `adb reverse`: node forward.mjs <address> <from>:<to>...
import { connect, createServer } from 'node:net'
const [, , address, ...pairs] = process.argv
for (const pair of pairs) {
  const [from, to] = pair.split(':').map(Number)
  createServer((device) => {
    const host = connect(to, '127.0.0.1')
    device.pipe(host).pipe(device)
    device.on('error', () => host.destroy()).on('close', () => host.destroy())
    host.on('error', () => device.destroy()).on('close', () => device.destroy())
  }).listen(from, address, () =>
    console.log(`${address}:${from} -> 127.0.0.1:${to}`),
  )
}
