# Captures of #4671

Taken from the built app with the repository's e2e setup and fixtures, with no
network. The film's title and the people are made up.

- `*-title-502`: the search for a file answers an HTML 502 (the TV browser's
  page, the Chromecast receiver and the site that casts to it).
- `*-title-late`: the search never answers, and its 90 s pass on a fake clock.
- `*-code-502` and `*-code-late`: the same for the code a TV's browser asks.
