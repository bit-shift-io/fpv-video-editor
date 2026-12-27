# Glossary

## AppContext
A plain object passed through the call stack that carries all injectable dependencies (`processor`, `collection`). Created once at the entry point and threaded down through interactive mode, prompts, and run functions. The default instance wires up real ffmpeg and filesystem implementations.

## IVideoProcessor
Interface over the ffmpeg operations (join, convert, extract, audio, speed, image-to-video). The real implementation lives in `video-processor.ts`; tests supply a mock object that satisfies the same interface.

## IFileCollection
Interface over filesystem listing operations (list video files, list image files, list subdirectories). The real implementation lives in `collection.ts`; tests supply a mock object.

## run function
The action layer of a command — pure logic: resolve paths, build auto-output names, call `ctx.processor`, handle spinner feedback. Accepts an `AppContext` as its last optional parameter (defaults to `defaultContext`).

## prompt function
The interactive TUI layer of a command — uses `@inquirer/prompts` to gather user input, then delegates to the corresponding `run` function. Not unit-tested (inquirer requires a real TTY); accepts `AppContext` and threads it through to `run`.

## ISpinner / IOra
`IOra` is the type of the `ctx.ora` factory: `(text: string) => ISpinner`. `ISpinner` covers the `start`, `succeed`, `fail`, and `stop` methods used by `run*` functions. Both are defined in `src/context.ts`. The real `defaultContext` wraps the `ora` npm package; tests pass a `vi.fn()` stub.

## command
A single editor operation (import, join, convert, extract, bulk-extract, audio, speed, stabilise, image). Each lives in `src/commands/<name>/` with `run.ts`, `prompt.ts`, `index.ts`, and `__tests__/run.unit.test.ts`.

## BulkClip
A single extraction job parsed from a bulk text file: `{ videoPath: string; startTime: string; endTime: string }`. Produced by `parseBulkFile` and consumed by `runBulkExtract`.

## bulk file
A plain-text file listing one or more video paths, each followed by time-range lines in `<start>-<end>` format. Blank lines are skipped. Trailing text after the end time is treated as a comment and ignored.

## Frame command
Places a clip centred over a background image at a 720p, 1080p or 1440p 16:9 output (1440p by default, so `convert` needs no upscale). The background covers the frame (scaled, centre-cropped). Not a general compositor: centre position only.

## Frame size
How large the clip is drawn in a frame command, as a scale percentage: 0% is the original size, 100% the largest fit preserving aspect ratio, linear in between and even-rounded (default 80%). A clip larger than the output is an error, not a frame size.

## Video sources
- **Goggles** (Emax Transporter 2): 640×480 (4:3) at ~30 fps (the exact rate varies per file, e.g. 29.7–30.0). MJPEG yuvj422p + PCM s16le 8 kHz mono AVI, ~7 Mbps. Already in the working format.
- **fpvDROID** (phone app, the main source going forward): 860×484 (~16:9) at 59.94 fps. HEVC MP4, ~8.5 Mbps, no audio, a keyframe every 1 s. Brought into the working format with the import command.

Because the two differ in size and frame rate, joining them always takes the re-encode path, which scales to the chosen size and resamples every clip to the highest frame rate among them.

## Working format
MJPEG video (yuvj422p) + PCM s16le 8 kHz mono audio in an AVI: what the goggles record, and what `import` and `speed` produce. All-intra, so stream-copy cuts are frame-accurate and fast. Clips in it join with the fast concat path when their resolution matches. `convert` turns the finished edit into limited-range H.264/AAC MP4 for YouTube, optionally upscaled to 1440p and encoded as AV1 (`--upscale`) so YouTube gives it its higher-bitrate streams while keeping the upload small.

## Import command
Converts videos (mainly fpvDROID HEVC MP4s) into the working format, writing `<name>.avi` beside each source and skipping outputs that already exist.

## Stabilise command
Smooths shaky camera motion from the pixels alone (no gyro data) using ffmpeg's vid.stab in two passes: `vidstabdetect` writes per-frame motion to a temporary `.trf` file, `vidstabtransform` smooths it over `smoothing` frames and applies a single fixed zoom (`optzoom=1`) plus any extra `zoom`. Output is the working format. Does not correct rolling shutter, and does not add frames.
