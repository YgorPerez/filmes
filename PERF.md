# Performance log

Each attempt, kept or not, with the numbers that decided it.

| Date       | Idea                                                                                                              | Baseline → Result                                                                                                                                                                                                                                                                                                                                                                                   | Verdict   | Why                                                                                                                                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-24 | #3416, TV: Início draws only the shelves near the page and the cards near each shelf's scroll (`shelf-window.ts`) | Opening, longest UI frame: 2972 (2923–2989) → 562 (542–633) ms. Back from a title: 2267 (2196–2287) → 471 (469–477) ms. Steps, 0.8 s apart: p50 300 → 24 ms, janky 100% → 9%, `prepareTree` 150 → 2.4 ms a frame. Held, 0.12 s apart: p50 300 → 28 ms, janky 100% → 19%, `prepareTree` 151 → 2.8 ms. Views attached after opening: 2522 → 621. Image textures after the steps: 138 → 56 MB, of 99.5 | Kept      | The cost of a frame followed what was attached. The run does not tell the walk of the tree from the pictures that overflowed the texture cache: both went down together                                     |
| 2026-12-24 | #3416, TV: decode the posters at the size they are drawn (`resizeMethod="resize"`)                                | Not measured                                                                                                                                                                                                                                                                                                                                                                                        | Not tried | It was for posters that still overflowed the cache or decoded in the way of a frame. They do neither: 70 MB of 99.5 after a held remote, and the decoding, some 10 ms a picture, is on Fresco's own threads |

How the first row was measured: medians (lowest–highest) of 3 cold runs of each
build on the owner's TV (Smart TV Pro, Android 14), a release build of the
fixture app, its Início filled up to 14 shelves and 200 titles with 342x513
posters. Keys by one `monkey` script. The longest UI frame
(`Choreographer#doFrame`) and `prepareTree` come from a Perfetto trace; p50,
janky frames and textures from `dumpsys gfxinfo`; views from `dumpsys meminfo`.

Left over: 317 ms of the longest frame as Início opens is one native view of
`finder-device`, 205 ms of it the start of the WebView (`WebViewChromium.init`,
one trace). The held remote still has 5 or 6 frames over 100 ms, from 60, as
shelves come onto the page.
