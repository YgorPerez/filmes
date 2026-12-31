// Whatever a process opens answers on this machine alone.
import { Server } from 'node:net'
const listen = Server.prototype.listen
Server.prototype.listen = function (first, ...rest) {
  const done = [first, ...rest].find((one) => typeof one === 'function')
  const port = typeof first === 'object' && first ? first.port : first
  if (port === undefined || Number.isNaN(Number(port)))
    return listen.call(this, first, ...rest)
  return listen.call(this, { port: Number(port), host: '127.0.0.1' }, done)
}
