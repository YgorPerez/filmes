// Which addresses are on the public internet: a name or a link that came from
// outside never takes the server to its own machine or network.
import { BlockList, isIP, isIPv4 } from 'node:net'

const special = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  special.addSubnet(network, prefix)

/** The IPv6 given out to the internet; loopback, private, link-local and
 * IPv4 written as IPv6 are all outside it. */
const global = new BlockList()
global.addSubnet('2000::', 3, 'ipv6')
/** What is inside it and still leads elsewhere: Teredo and 6to4, which carry
 * an IPv4 address, and the ones for documentation. */
const tunnels = new BlockList()
tunnels.addSubnet('2001::', 23, 'ipv6')
tunnels.addSubnet('2001:db8::', 32, 'ipv6')
tunnels.addSubnet('2002::', 16, 'ipv6')
tunnels.addSubnet('3fff::', 20, 'ipv6')

/** Whether `address`, an IPv4 or IPv6 one, is on the public internet. */
export function publicAddress(address: string) {
  if (isIPv4(address)) return !special.check(address)
  return (
    isIP(address) === 6 &&
    global.check(address, 'ipv6') &&
    !tunnels.check(address, 'ipv6')
  )
}

/** The IP address a URL's host is, without the brackets of an IPv6 one;
 * undefined for a name. */
export function addressOf({ hostname }: URL) {
  const address = hostname.replace(/^\[|\]$/g, '')
  return isIP(address) ? address : undefined
}

const LONGEST = 4096

/** `value`, when it is an address to follow: `https://`, without a user or a
 * password, and not one of this machine or a private network by itself. What
 * its name resolves to is checked when it is asked for. */
export function safeAddress(value: unknown, base?: URL) {
  const url = typeof value === 'string' ? URL.parse(value, base?.href) : null
  if (!url || url.href.length > LONGEST || url.protocol !== 'https:') return
  if (url.username || url.password) return
  const address = addressOf(url)
  const reached = address
    ? publicAddress(address)
    : /\.[a-z][a-z0-9-]*$/i.test(url.hostname) &&
      !/\.(?:localhost|local|internal)$/i.test(url.hostname)
  if (!reached) return
  url.hash = ''
  return url
}
