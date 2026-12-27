# FPV Video Editor CLI

A simple TypeScript-based CLI tool to process and join AVI files for YouTube upload. Designed for low-quality FPV footage where small file size is preferred.

## Features

1. **Join Videos**: Combine all `.avi` files in a directory into a single MP4.
2. **Convert for YouTube**: Convert AVI files to YouTube-optimized MP4 (H.264/AAC).
3. **Audio Management**: Strip audio from a video or replace it with background music.
4. **Frame Video**: Place a small clip centred over a background image at 720p, 1080p or 1440p.
5. **Import fpvDROID Videos**: Convert phone recordings (HEVC MP4) into the goggles' MJPEG/PCM AVI working format.
6. **Stabilise**: Smooth out shaky motion by tracking the picture between frames (software Gyroflow-style, no gyro data).

## Prerequisites

- **Node.js**: v14 or later.
- **FFmpeg**: Must be installed on your system.
  - Mac: `brew install ffmpeg`
  - Linux: `sudo apt install ffmpeg`

## Installation

```bash
git clone https://github.com/bit-shift-io/fpv-video-editor.git
cd fpv-video-editor
npm install
```

## Usage

You can run the tool using `npx ts-node src/index.ts`.

### Video sources

| Source | Resolution | Frame rate | Format |
|---|---|---|---|
| Emax Transporter 2 goggles | 640×480 (4:3) | ~30 fps | MJPEG + PCM AVI |
| fpvDROID | 860×484 (~16:9) | 59.94 fps | HEVC MP4, no audio |

Joining the two re-encodes: clips are scaled to the chosen size and resampled to the highest frame rate.

### Workflow

Edit in the **working format** (MJPEG video + PCM audio in an AVI, as the goggles record), then encode once to H.264 for YouTube with `convert`.
Every MJPEG frame is a keyframe, so `extract`, `join` and `audio` stream-copy with frame-accurate cuts and run in seconds.

### 0. Import fpvDROID videos
```bash
npx ts-node src/index.ts import ./data
```
- Accepts files and/or directories; a directory imports every non-AVI video in it.
- Writes `<name>.avi` beside each source and skips any that already exist, so re-running is cheap.
- Keeps resolution and frame rate; adds a silent 8 kHz mono track when the source has no audio, to match the goggle files.
- Runs at roughly 12× real time. The AVIs are about 5× the size of the MP4s: keep the MP4s as your archive and delete the AVIs when done.
- Needs an ffmpeg build with the HEVC decoder (on Fedora, RPM Fusion's `ffmpeg`, not `ffmpeg-free`).

### 1. Join AVI files in a directory
```bash
npx ts-node src/index.ts join ./data -o ./full_session.mp4
```

### 2. Convert to YouTube format
```bash
npx ts-node src/index.ts convert ./full_session.avi            # -> full_session_yt.mp4
npx ts-node src/index.ts convert ./full_session.avi --upscale  # -> full_session_yt1440.mp4
```
- H.264/AAC MP4, converted to the limited colour range YouTube expects.
- `--upscale` scales to 1440p (lanczos; anything already 1440p or taller is left alone). It adds no detail, but YouTube encodes 1440p+ uploads with far more bitrate (VP9/AV1) than SD ones, so the upload loses much less after YouTube re-encodes it. It encodes AV1 (SVT-AV1), which YouTube accepts and which is about half the size of H.264 at the same quality: roughly 2 MB per second of 60 fps footage (a third less than H.264 at the same size, and higher quality). Encodes at about real time. Some local players can't play AV1; that only matters if you want to watch the file before uploading.
- `--upscale` needs an ffmpeg built with `libsvtav1` (check with `ffmpeg -encoders | grep svtav1`).

### 3. Strip audio (not needed, just use step 4)
```bash
npx ts-node src/index.ts audio ./full_session.mp4
```

### 4. Replace audio with music
```bash
npx ts-node src/index.ts audio ./full_session.mp4 -r ./music/music.mp3
```

### 5. Frame a clip over a background image
```bash
npx ts-node src/index.ts frame ./joined_video.avi ./background.jpg --res 1440 --scale 80
```
- `--res` (default 1440): `720` (1280×720), `1080` (1920×1080) or `1440` (2560×1440). 1440p output is already the size `convert` upscales to, so it needs no upscale.
- `--scale` (percent, default 80): `0` keeps the clip at its original size, `100` scales it to the largest fit, anything between is linear.
- The background is scaled to cover the frame and centre-cropped.
- Output defaults to `<clip>_<res>p.mp4` beside the clip; override with `-o`.
- A clip larger than the chosen output aborts with a message and writes nothing.

### 6. Stabilise a clip
```bash
npx ts-node src/index.ts stabilise ./clip.avi --smoothing 15 --zoom 0
```
- Two passes with ffmpeg's vid.stab: the first tracks how the picture moves between frames, the second smooths that camera path and shifts/rotates each frame onto it.
- Zooms in by one fixed amount for the whole clip, just enough to hide the moving borders, and lightly sharpens to make up for it.
- `--smoothing` (frames, default 15): higher is smoother but crops more and fights intended moves like flips and fast yaw. 10–30 suits FPV.
- `--zoom` (percent, default 0): extra crop on top of the automatic zoom.
- Writes `<name>_stable.avi` in the working format; resolution, frame rate and audio are kept, so it joins with the fast path. Runs at about real time.
- Fixes whole-frame shake only: rolling-shutter jello and prop vibration remain. Analog breakup can confuse the tracking for a few frames.
- Needs an ffmpeg built with `libvidstab` (check with `ffmpeg -filters | grep vidstab`).

## Developer notes

- Built with `commander`, `fluent-ffmpeg`, `ora`, and `chalk`.
- Uses TypeScript for safety and speed.
