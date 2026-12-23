// Runs inside the sandbox, which has no network: carries a loopback port to the one socket that leaves it
// (`gateway.ts`), and ends with the command it runs.
//
//   node relay.ts <socket> <port> <command> [argument…]

import { spawn } from 'node:child_process'
import { connect, createServer } from 'node:net'

const [socket = '', port, command = '', ...args] = process.argv.slice(2)

const server = createServer((inside) => {
  const outside = connect(socket)
  const end = () => {
    inside.destroy()
    outside.destroy()
  }
  inside.on('error', end).on('close', end)
  outside.on('error', end).on('close', end)
  inside.pipe(outside).pipe(inside)
})
server.listen(Number(port), '127.0.0.1', () => {
  const child = spawn(command, args, { stdio: 'inherit' })
  child.on('error', () => process.exit(127))
  child.on('exit', (code) => process.exit(code ?? 1))
})
