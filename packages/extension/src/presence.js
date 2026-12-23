// Tells the Finder's page that the extension is here, and its version. It
// reads nothing of the page and sends nothing anywhere.
document.documentElement.dataset.finderExtension =
  chrome.runtime.getManifest().version
