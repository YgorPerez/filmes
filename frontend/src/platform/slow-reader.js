// Runs in the worker's slow page (#2685, #3169), without the app or its
// bundles: the skeleton of the page this tab waits for. The worker holds the
// one request of this tab: wait for it, never load the address beside it.
const SHAPES = [
  [/^\/$/u, 'home'],
  [/^\/(?:explorar|para-ver|diario|lancamentos)(?:\/|$)/u, 'grid'],
  [/^\/(?:filme|serie)\//u, 'film'],
  [/^\/(?:sessoes|listas|casas|amigos|nome)(?:\/|$)/u, 'list'],
  [/estatisticas|retrospectiva/u, 'stats'],
  [/^\/(?:u|pessoas|voce|meu-gosto)(?:\/|$)/u, 'person'],
]
/** What is left of a page's 10 s: the worker shows this one after 3 s. */
const LEFT_MS = 7000

function show(name) {
  const { content } = document.querySelector(`template[data-show=${name}]`)
  document.querySelector('[data-shown]').replaceChildren(content)
}

function wait() {
  const here = location.href
  let turn = 0

  // The id goes in the referrer, which tells the worker which tab this is.
  // Without one ("gone": the browser stopped the worker, and the request with
  // it) the same step loads the address again.
  function open(id) {
    stop()
    const from = new URL(here)
    from.searchParams.set('finder-slow', id)
    history.replaceState(null, '', from)
    location.replace(here)
  }

  function ask() {
    const worker = navigator.serviceWorker.controller
    if (!worker) {
      open('gone')
      return
    }
    const mine = ++turn
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = ({ data }) => {
      if (mine === turn) open(data)
    }
    worker.postMessage('finder-slow', [port2])
  }

  function stop() {
    turn++
    clearInterval(pulse)
    clearTimeout(limit)
    removeEventListener('offline', offline)
    removeEventListener('pageshow', back)
  }
  const offline = () => open('gone')
  const back = ({ persisted }) => {
    if (persisted) ask()
  }

  // Asking again finds out if the browser stopped the worker.
  const pulse = setInterval(ask, 5000)
  const limit = setTimeout(() => {
    stop()
    show('failed')
  }, LEFT_MS)
  addEventListener('offline', offline)
  addEventListener('pageshow', back)
  ask()
}
// The room of the page to come, so it does not flash.
if (viewingPath(location.pathname))
  document.documentElement.dataset.theme = 'dark'
show(SHAPES.find(([path]) => path.test(location.pathname))?.[1] ?? 'text')
wait()
