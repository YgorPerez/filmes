// Whatever a process opens answers on this machine alone.
import { Server } from 'node:net'
const listen = Reflect.get(Server.prototype, 'listen')
Server.prototype.listen = new Proxy(listen, {
  apply(target, server, args) {
    const [first] = args
    const port = typeof first === 'object' && first ? first.port : first
    if (port === undefined || Number.isNaN(Number(port)))
      return Reflect.apply(target, server, args)
    const done = args.find((one) => typeof one === 'function')
    return Reflect.apply(target, server, [
      { port: Number(port), host: '127.0.0.1' },
      done,
    ])
  },
})
