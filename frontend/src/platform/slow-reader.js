// Runs in the worker's slow page (#2685), without the app or its bundles.
// The worker holds the one request of this tab: wait for it, never load
// the address beside it.
function wait() {
  const main = document.querySelector('main')
  const lead = main.querySelector('p')
  const [retry, back] = main.querySelectorAll('button')
  const here = location.href
  let turn = 0

  lead.setAttribute('role', 'status')
  retry.type = 'button'
  retry.onclick = () => {
    // One line on a phone, so the buttons stay where the tap was.
    lead.textContent = 'Ainda sem resposta. Ela abre sozinha.'
    ask()
  }
  // Opened from outside, there is nowhere to go back to.
  if (history.length > 1) back.onclick = () => history.back()
  else back.remove()

  // The id goes in the referrer, which tells the worker which tab this is.
  // Without one ("gone": the browser stopped the worker, and the request with
  // it) the same step loads the address again.
  function open(id) {
    clearInterval(pulse)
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

  // Asking again keeps the worker awake, and finds out if it was stopped.
  const pulse = setInterval(ask, 20000)
  ask()
  window.addEventListener('offline', () => open('gone'))
  window.addEventListener('pageshow', ({ persisted }) => {
    if (persisted) ask()
  })
}
wait()
