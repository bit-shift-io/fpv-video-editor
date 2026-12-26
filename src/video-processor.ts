import ffmpeg from 'fluent-ffmpeg';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

function probeFile(filePath: string): Promise<any> {
    return new Promise((resolve, reject) => {
        ffmpeg.ffprobe(filePath, (err, data) => err ? reject(err) : resolve(data));
    });
}

export interface VideoInfo {
    width: number;
    height: number;
    codecName: string;
    hasAudio: boolean;
    duration: number;
}

export interface IVideoProcessor {
    getVideoInfo(filePath: string): Promise<VideoInfo>;
    joinVideos(directoryOrFiles: string | string[], output: string, target?: { width: number; height: number }): Promise<void>;
    convertToYouTube(input: string, output: string, options?: ConvertOptions): Promise<void>;
    processAudio(input: string, output: string, audioFiles?: string[]): Promise<void>;
    extractClip(input: string, startTime: string, endTime: string, output: string): Promise<void>;
    changeSpeed(input: string, output: string, speed: number): Promise<void>;
    imageToVideo(imagePath: string, duration: number, output: string): Promise<void>;
    frameVideo(video: string, background: string, output: string, outW: number, outH: number, clipW: number, clipH: number): Promise<void>;
    importVideo(input: string, output: string): Promise<void>;
    stabiliseVideo(input: string, output: string, options: StabiliseOptions): Promise<void>;
}

export interface ConvertOptions {
    /** Scale up to 1440p (when smaller) so YouTube serves its higher-bitrate VP9/AV1 streams. */
    upscale?: boolean;
}

/** Output height for convert's upscale: the lowest height YouTube gives its high-bitrate treatment. */
export const UPSCALE_HEIGHT = 1440;

/**
 * Video filter for convert: optional lanczos upscale to UPSCALE_HEIGHT (never down), then 8-bit 4:2:0.
 * out_range=tv turns the working format's full-range (yuvj) MJPEG into the limited range YouTube
 * expects; left full-range, uploads can come out with crushed blacks or washed-out colour.
 */
export function youTubeFilter(options: ConvertOptions = {}): string {
    if (!options.upscale) return 'scale=out_range=tv,format=yuv420p';
    // max() leaves anything already 1440p or taller at its own height; -2 keeps the aspect with an even width.
    return `scale=-2:'max(ih,${UPSCALE_HEIGHT})':flags=lanczos:out_range=tv,setsar=1,format=yuv420p`;
}

/**
 * Video codec and rate control for convert. Plain: H.264. Upscaled: AV1 (SVT-AV1), which YouTube
 * accepts as an upload. Measured on a 10 s analog fpvDROID clip at 1440p against a lossless upscale:
 * x264 CRF 18 capped at 24 Mbps gave 30.7 MB at VMAF 93.7; SVT-AV1 preset 8 CRF 40 gave 16.7 MB at
 * VMAF 96.6 in the same encode time. tune=0 favours how it looks over PSNR; film-grain synthesis is off
 * so the analog grain is encoded as it is, not replaced by synthetic grain.
 */
export function youTubeVideoOptions(options: ConvertOptions = {}): string[] {
    return options.upscale
        ? ['-c:v libsvtav1', '-preset 8', '-crf 40', '-svtav1-params tune=0:film-grain=0']
        : ['-c:v libx264', '-crf 23', '-preset medium'];
}

export interface StabiliseOptions {
    /** Frames either side of each frame that the camera path is averaged over. Larger is smoother but crops more. */
    smoothing: number;
    /** Extra zoom in percent on top of the zoom needed to hide the borders. */
    zoom: number;
}

export async function getVideoInfo(filePath: string): Promise<VideoInfo> {
    const data = await probeFile(filePath);
    const vs = data.streams.find((s: any) => s.codec_type === 'video');
    return {
        width: vs?.width ?? 0,
        height: vs?.height ?? 0,
        codecName: vs?.codec_name ?? '',
        hasAudio: data.streams.some((s: any) => s.codec_type === 'audio'),
        duration: data.format.duration ?? 0,
    };
}

/** Parses an ffprobe rate such as "60000/1001" into frames per second (0 when unknown). */
export function parseFrameRate(rate: string | undefined): number {
    if (!rate) return 0;
    const [num, den] = rate.split('/').map(Number);
    const fps = den ? num / den : num;
    return Number.isFinite(fps) && fps > 0 ? fps : 0;
}

/** The highest video frame rate among probed files, as ffprobe wrote it (e.g. "60000/1001"), or undefined. */
export function highestFrameRate(probes: any[]): string | undefined {
    let best: string | undefined;
    for (const p of probes) {
        const rate = p.streams.find((s: any) => s.codec_type === 'video')?.r_frame_rate;
        if (parseFrameRate(rate) > parseFrameRate(best)) best = rate;
    }
    return best;
}

/**
 * Joins video files into a single AVI.
 * When target is omitted all files must share the same codec and resolution — a fast
 * stream-copy is used.  When target is provided every clip is scaled and re-encoded,
 * which handles mixed codecs, resolutions, frame rates, and audio-less clips (e.g. image-to-video).
 */
export async function joinVideos(
    directoryOrFiles: string | string[],
    output: string,
    target?: { width: number; height: number },
): Promise<void> {
    let files: string[];

    if (Array.isArray(directoryOrFiles)) {
        files = directoryOrFiles;
        if (files.length === 0) throw new Error('No files provided to join');
    } else {
        files = fs.readdirSync(directoryOrFiles)
            .filter(file => file.toLowerCase().endsWith('.avi') || file.toLowerCase().endsWith('.mp4'))
            .sort()
            .map(file => path.join(directoryOrFiles, file));
        if (files.length === 0) throw new Error('No compatible video files found in directory');
    }

    const absoluteFiles = files.map(f => path.resolve(f));

    if (!target) {
        // Fast path: stream copy via concat demuxer (all files must be identical format).
        const listPath = path.join('/tmp', `ffmpeg_concat_${Date.now()}.txt`);
        const listContent = absoluteFiles.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n');
        fs.writeFileSync(listPath, listContent);

        return new Promise((resolve, reject) => {
            ffmpeg()
                .input(listPath)
                .inputOptions(['-f concat', '-safe 0'])
                .outputOptions(['-c copy'])
                .on('error', (err: any) => {
                    if (fs.existsSync(listPath)) fs.unlinkSync(listPath);
                    reject(new Error(err));
                })
                .on('end', () => {
                    if (fs.existsSync(listPath)) fs.unlinkSync(listPath);
                    resolve();
                })
                .save(output);
        });
    }

    // Re-encode path: scale everything to target resolution, synthesise silence where needed.
    const probes = await Promise.all(absoluteFiles.map(probeFile));
    const hasAudio = probes.map(p => p.streams.some((s: any) => s.codec_type === 'audio'));
    const { width: targetW, height: targetH } = target;
    // Concat keeps the first clip's frame rate, so mixed rates (goggles 30 fps, fpvDROID 60 fps)
    // would play too slow or too fast. Resample every clip to the highest rate among them.
    const frameRate = highestFrameRate(probes);
    const fpsFilter = frameRate ? `fps=${frameRate},` : '';

    return new Promise((resolve, reject) => {
        const cmd = ffmpeg() as any;
        for (const f of absoluteFiles) cmd.input(f);

        const n = absoluteFiles.length;
        const filterParts: string[] = [];
        let concatInputs = '';

        for (let i = 0; i < n; i++) {
            filterParts.push(
                `[${i}:v]scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,` +
                `pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2,${fpsFilter}setsar=1[v${i}]`
            );
            if (hasAudio[i]) {
                filterParts.push(`[${i}:a]aformat=sample_rates=44100:channel_layouts=stereo[a${i}]`);
            } else {
                const duration = probes[i].format.duration as number;
                filterParts.push(`aevalsrc=0:c=stereo:s=44100:d=${duration}[a${i}]`);
            }
            concatInputs += `[v${i}][a${i}]`;
        }

        filterParts.push(`${concatInputs}concat=n=${n}:v=1:a=1[outv][outa]`);

        cmd
            .complexFilter(filterParts.join(';'))
            .outputOptions(['-map [outv]', '-map [outa]', '-c:v mjpeg', '-q:v 3', '-pix_fmt yuvj422p', '-c:a pcm_s16le'])
            .on('error', (err: any) => reject(new Error(err)))
            .on('end', () => resolve())
            .save(output);
    });
}

/**
 * Converts a video to a YouTube-optimized format (H.264/AAC MP4; AV1/AAC MP4 when upscaling).
 * With upscale, scales to 1440p first: this adds no detail, but YouTube encodes 1440p+ uploads
 * with far more bitrate (VP9/AV1) than SD ones, so less of the picture is lost after upload.
 */
export async function convertToYouTube(input: string, output: string, options: ConvertOptions = {}): Promise<void> {
    return new Promise((resolve, reject) => {
        (ffmpeg(input) as any)
            .outputOptions([
                ...youTubeVideoOptions(options),
                '-c:a aac',
                '-b:a 128k',
                `-vf ${youTubeFilter(options)}`,
                '-movflags +faststart',
            ])
            .on('error', (err: any) => reject(new Error(err)))
            .on('end', () => resolve())
            .save(output);
    });
}

/**
 * Strips audio from a file and optionally adds new audio files.
 */
export async function processAudio(input: string, output: string, audioFiles?: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
        const command = ffmpeg(input) as any;

        // Stream-copy the video: re-encoding (e.g. H.264 -> MJPEG) bloats the file and loses quality.
        if (!audioFiles || audioFiles.length === 0) {
            command.outputOptions(['-map 0:v', '-c:v copy', '-an']);
        } else {
            audioFiles.forEach(audio => {
                command.input(audio).inputOptions(['-stream_loop', '-1']);
            });
            // Only the first audio file is used, looped or truncated to the video length.
            // AVI keeps PCM for compatibility with the original FPV files; MP4 etc. can't hold PCM.
            const audioCodec = output.toLowerCase().endsWith('.avi') ? 'pcm_s16le' : 'aac';
            command.outputOptions([
                '-map 0:v:0',
                '-map 1:a:0',
                '-c:v copy',
                `-c:a ${audioCodec}`,
                '-shortest',
            ]);
        }

        command
            .on('error', (err: any) => reject(new Error(err)))
            .on('end', () => resolve())
            .save(output);
    });
}

/**
 * Extracts a sub-clip from a video between startTime and endTime.
 * Uses stream-copy (-c copy) for a fast, lossless extraction.
 *
 * Times can be in seconds or any format ffmpeg accepts (e.g. "HH:MM:SS").
 */
export async function extractClip(
    input: string,
    startTime: string,
    endTime: string,
    output: string
): Promise<void> {
    return new Promise((resolve, reject) => {
        (ffmpeg(input) as any)
            .outputOptions([`-ss ${startTime}`, `-to ${endTime}`, '-c copy'])
            .on('error', (err: any) => reject(new Error(err)))
            .on('end', () => resolve())
            .save(output);
    });
}

/**
 * Changes the playback speed of a video.
 * speed > 1.0 is faster, speed < 1.0 is slower (slow motion).
 * A negative speed plays the video (and audio) in reverse at |speed|.
 * Reversing buffers the whole clip in memory.
 */
export async function changeSpeed(
    input: string,
    output: string,
    speed: number
): Promise<void> {
    if (speed === 0 || !Number.isFinite(speed)) throw new Error('Speed must be a non-zero number');
    const reverse = speed < 0;
    const rate = Math.abs(speed);

    return new Promise((resolve, reject) => {
        // Video filter: setpts = (1/speed)*(PTS-STARTPTS)
        // Normalizing PTS ensures the output starts at time 0.
        const videoFilter = `${reverse ? 'reverse,' : ''}setpts=${(1 / rate).toFixed(4)}*(PTS-STARTPTS)`;

        // Audio filter: atempo (must be between 0.5 and 2.0)
        // If outside this range, we need to chain atempo filters.
        const audioFilters: string[] = reverse ? ['areverse'] : [];
        let tempSpeed = rate;
        while (tempSpeed > 2.0) {
            audioFilters.push('atempo=2.0');
            tempSpeed /= 2.0;
        }
        while (tempSpeed < 0.5) {
            audioFilters.push('atempo=0.5');
            tempSpeed /= 0.5;
        }
        audioFilters.push(`atempo=${tempSpeed.toFixed(4)}`);
        const audioFilter = audioFilters.join(',');

        (ffmpeg(input) as any)
            .videoFilters(videoFilter)
            .audioFilters(audioFilter)
            // Use MJPEG and PCM for compatibility with the original FPV AVI files
            // This allows the 'join' command (which uses stream copy) to work correctly.
            .videoCodec('mjpeg')
            .audioCodec('pcm_s16le')
            // Without -q:v ffmpeg falls back to a low default bitrate (~1/4 of the working format's).
            .outputOptions(['-q:v 3', '-pix_fmt yuvj422p'])
            .on('error', (err: any) => reject(new Error(err)))
            .on('end', () => resolve())
            .save(output);
    });
}

/**
 * Creates a video from a static image looped for a specified duration.
 * Supports PNG and JPEG images.
 */
export async function imageToVideo(
    imagePath: string,
    duration: number,
    output: string
): Promise<void> {
    if (duration <= 0) throw new Error('Duration must be greater than 0');

    return new Promise((resolve, reject) => {
        (ffmpeg(imagePath) as any)
            .inputOptions(['-loop 1'])
            .outputOptions([
                '-c:v libx264',
                '-crf 23',
                '-preset medium',
                '-pix_fmt yuv420p',
                `-t ${duration}`
            ])
            .on('error', (err: any) => reject(new Error(err)))
            .on('end', () => resolve())
            .save(output);
    });
}


/**
 * Places a clip, scaled to clipW×clipH, centred over a background image that
 * covers an outW×outH frame. Output is H.264 MP4 at the clip's frame rate,
 * with the clip's audio as AAC when it has any. Ends when the clip ends.
 */
export async function frameVideo(
    video: string,
    background: string,
    output: string,
    outW: number,
    outH: number,
    clipW: number,
    clipH: number,
): Promise<void> {
    const probe = await probeFile(video);
    const vs = probe.streams.find((s: any) => s.codec_type === 'video');
    const hasAudio = probe.streams.some((s: any) => s.codec_type === 'audio');
    const frameRate = vs?.r_frame_rate || '30';

    const filter =
        `[1:v]scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},setsar=1[bg];` +
        `[0:v]scale=${clipW}:${clipH},setsar=1[fg];` +
        `[bg][fg]overlay=(W-w)/2:(H-h)/2:shortest=1,format=yuv420p[v]`;

    return new Promise((resolve, reject) => {
        (ffmpeg() as any)
            .input(video)
            .input(background)
            .inputOptions(['-loop 1', `-framerate ${frameRate}`])
            .complexFilter(filter)
            .outputOptions([
                '-map [v]',
                ...(hasAudio ? ['-map 0:a', '-c:a aac', '-b:a 192k'] : []),
                '-c:v libx264',
                '-crf 23',
                '-preset medium',
                '-movflags +faststart',
                '-shortest',
            ])
            .on('error', (err: any) => reject(new Error(err.message ?? err)))
            .on('end', () => resolve())
            .save(output);
    });
}

/**
 * Converts a video (e.g. an fpvDROID HEVC MP4) into the working format the goggles record:
 * MJPEG (yuvj422p) + PCM s16le 8 kHz mono in an AVI. Every frame is a keyframe, so
 * extract/join/audio can stream-copy with frame-accurate cuts, and goggle clips, imported
 * clips and speed outputs all join with the fast concat path when their sizes match.
 * Resolution and frame rate are kept; a silent track is added when the source has no audio.
 */
export async function importVideo(input: string, output: string): Promise<void> {
    const probe = await probeFile(input);
    const hasAudio = probe.streams.some((s: any) => s.codec_type === 'audio');
    const duration = probe.format.duration as number;

    return new Promise((resolve, reject) => {
        const cmd = ffmpeg(input) as any;
        if (!hasAudio) {
            cmd.complexFilter(`aevalsrc=0:c=mono:s=8000:d=${duration}[silence]`);
        }
        cmd
            .outputOptions([
                '-map 0:v:0',
                hasAudio ? '-map 0:a:0' : '-map [silence]',
                '-c:v mjpeg',
                '-q:v 3',
                '-pix_fmt yuvj422p',
                '-c:a pcm_s16le',
                '-ar 8000',
                '-ac 1',
                '-shortest',
            ])
            .on('error', (err: any) => reject(new Error(err.message ?? err)))
            .on('end', () => resolve())
            .save(output);
    });
}

/**
 * Quotes a path for use as an ffmpeg filter option value. Inside single quotes everything is
 * literal (colons included); a quote itself is closed, escaped and reopened.
 */
export function quoteFilterPath(p: string): string {
    return `'${p.replace(/'/g, "'\\''")}'`;
}

/** Pass 1 filter: track feature points between frames and write the camera motion to trfPath. */
export function stabiliseDetectFilter(trfPath: string): string {
    // FPV footage is very shaky, so look for large movements (shakiness) with many tracking fields (accuracy).
    return `vidstabdetect=shakiness=8:accuracy=15:result=${quoteFilterPath(trfPath)}`;
}

/** Pass 2 filter: smooth the camera path, move each frame onto it, and zoom to hide the borders. */
export function stabiliseTransformFilter(trfPath: string, options: StabiliseOptions): string {
    // optzoom=1 picks one fixed zoom for the whole clip that hides every border, so the framing
    // doesn't pump. unsharp makes up for the softening from the zoom-in.
    return `vidstabtransform=input=${quoteFilterPath(trfPath)}:smoothing=${options.smoothing}` +
        `:optzoom=1:zoom=${options.zoom}:interpol=bicubic,unsharp=5:5:0.6:3:3:0.4`;
}

/**
 * Stabilises a video from its pixels alone (no gyro data), in two passes with vid.stab:
 * pass 1 tracks how the picture moves between frames, pass 2 smooths that camera path and
 * shifts/rotates each frame onto it, zooming in just enough to hide the borders.
 * Output is the working format (MJPEG + PCM AVI); resolution, frame rate and audio are kept.
 * Rolling-shutter jello is not corrected.
 */
export async function stabiliseVideo(input: string, output: string, options: StabiliseOptions): Promise<void> {
    if (!Number.isInteger(options.smoothing) || options.smoothing < 1) throw new Error('Smoothing must be a whole number of frames, at least 1');
    if (!Number.isFinite(options.zoom) || options.zoom < 0) throw new Error('Zoom must be 0 or more percent');

    const trfPath = path.join(os.tmpdir(), `vidstab_${process.pid}_${Date.now()}.trf`);
    try {
        await new Promise<void>((resolve, reject) => {
            (ffmpeg(input) as any)
                .videoFilters(stabiliseDetectFilter(trfPath))
                .outputOptions(['-an', '-f null'])
                .on('error', (err: any) => reject(new Error(err.message ?? err)))
                .on('end', () => resolve())
                .save('-');
        });

        await new Promise<void>((resolve, reject) => {
            (ffmpeg(input) as any)
                .videoFilters(stabiliseTransformFilter(trfPath, options))
                .outputOptions([
                    '-map 0:v:0',
                    '-map 0:a:0?',
                    '-c:v mjpeg',
                    '-q:v 3',
                    '-pix_fmt yuvj422p',
                    '-c:a pcm_s16le',
                ])
                .on('error', (err: any) => reject(new Error(err.message ?? err)))
                .on('end', () => resolve())
                .save(output);
        });
    } finally {
        if (fs.existsSync(trfPath)) fs.unlinkSync(trfPath);
    }
}

export const videoProcessor: IVideoProcessor = {
    getVideoInfo,
    joinVideos,
    convertToYouTube,
    processAudio,
    extractClip,
    changeSpeed,
    imageToVideo,
    frameVideo,
    importVideo,
    stabiliseVideo,
};
