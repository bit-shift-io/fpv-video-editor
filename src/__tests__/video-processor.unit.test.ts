import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('fluent-ffmpeg');
import ffmpeg from 'fluent-ffmpeg';
import { changeSpeed, extractClip, frameVideo, processAudio, parseFrameRate, highestFrameRate, quoteFilterPath, stabiliseDetectFilter, stabiliseTransformFilter, stabiliseVideo, youTubeFilter, youTubeVideoOptions, convertToYouTube } from '../video-processor';

function makeMockChain() {
    const chain: any = {
        input: vi.fn().mockReturnThis(),
        inputOptions: vi.fn().mockReturnThis(),
        outputOptions: vi.fn().mockReturnThis(),
        on: vi.fn().mockImplementation((event: string, cb: () => void) => {
            if (event === 'end') cb();
            return chain;
        }),
        save: vi.fn().mockReturnThis(),
    };
    return chain;
}

describe('extractClip', () => {
    let mockChain: ReturnType<typeof makeMockChain>;

    beforeEach(() => {
        mockChain = makeMockChain();
        vi.mocked(ffmpeg).mockReturnValue(mockChain);
    });

    it('passes -ss as an output option so timestamps start at zero', async () => {
        await extractClip('input.avi', '10', '20', 'output.avi');
        const outputOptions: string[] = mockChain.outputOptions.mock.calls.flat(2);
        expect(outputOptions).toContain('-ss 10');
    });

    it('uses -to with the end time so the end frame is included', async () => {
        await extractClip('input.avi', '10', '20', 'output.avi');
        const outputOptions: string[] = mockChain.outputOptions.mock.calls.flat(2);
        expect(outputOptions).toContain('-to 20');
    });

    it('does not seek via input options', async () => {
        await extractClip('input.avi', '10', '20', 'output.avi');
        const inputOptions: string[] = mockChain.inputOptions.mock.calls.flat(2);
        expect(inputOptions.some((o: string) => o.includes('-ss'))).toBe(false);
    });
});

describe('frameVideo', () => {
    let mockChain: any;

    function probeReturns(streams: any[]) {
        (ffmpeg as any).ffprobe = vi.fn((_f: string, cb: (err: any, data: any) => void) => cb(null, { streams, format: { duration: 10 } }));
    }

    beforeEach(() => {
        mockChain = makeMockChain();
        mockChain.input = vi.fn().mockReturnThis();
        mockChain.complexFilter = vi.fn().mockReturnThis();
        vi.mocked(ffmpeg).mockReturnValue(mockChain);
    });

    it('covers the frame with the background and centres the scaled clip on it', async () => {
        probeReturns([{ codec_type: 'video', width: 640, height: 480 }, { codec_type: 'audio' }]);
        await frameVideo('clip.avi', 'bg.jpg', 'out.mp4', 1920, 1080, 1440, 1080);
        expect(mockChain.complexFilter).toHaveBeenCalledWith(
            '[1:v]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1[bg];' +
            '[0:v]scale=1440:1080,setsar=1[fg];' +
            '[bg][fg]overlay=(W-w)/2:(H-h)/2:shortest=1,format=yuv420p[v]',
        );
    });

    it('maps no audio when the clip is silent', async () => {
        probeReturns([{ codec_type: 'video', width: 640, height: 480 }]);
        await frameVideo('clip.avi', 'bg.jpg', 'out.mp4', 1920, 1080, 1440, 1080);
        const outputOptions: string[] = mockChain.outputOptions.mock.calls.flat(2);
        expect(outputOptions.some(o => o.includes('0:a'))).toBe(false);
    });
});

describe('processAudio', () => {
    let mockChain: ReturnType<typeof makeMockChain>;

    beforeEach(() => {
        mockChain = makeMockChain();
        vi.mocked(ffmpeg).mockReturnValue(mockChain);
    });

    const opts = () => mockChain.outputOptions.mock.calls.flat(2) as string[];

    it('strips audio by stream-copying video without re-encoding', async () => {
        await processAudio('in.mp4', 'out.mp4');
        expect(opts()).toEqual(expect.arrayContaining(['-c:v copy', '-an']));
    });

    it('stream-copies video when replacing audio', async () => {
        await processAudio('in.mp4', 'out.mp4', ['track.mp3']);
        expect(opts()).toContain('-c:v copy');
    });

    it.each([
        ['out.mp4', '-c:a aac'],
        ['out.avi', '-c:a pcm_s16le'],
    ])('encodes replacement audio for %s with %s', async (output, codec) => {
        await processAudio('in.avi', output, ['track.mp3']);
        expect(opts()).toContain(codec);
    });
});

describe('changeSpeed', () => {
    let mockChain: any;

    beforeEach(() => {
        mockChain = makeMockChain();
        mockChain.videoFilters = vi.fn().mockReturnThis();
        mockChain.audioFilters = vi.fn().mockReturnThis();
        mockChain.videoCodec = vi.fn().mockReturnThis();
        mockChain.audioCodec = vi.fn().mockReturnThis();
        vi.mocked(ffmpeg).mockReturnValue(mockChain);
    });

    it('encodes MJPEG at the working-format quality, not the low default bitrate', async () => {
        await changeSpeed('in.avi', 'out.avi', 2);
        expect(mockChain.outputOptions.mock.calls.flat(2)).toContain('-q:v 3');
    });

    it('does not reverse for a positive speed', async () => {
        await changeSpeed('in.avi', 'out.avi', 2);
        expect(mockChain.videoFilters).toHaveBeenCalledWith('setpts=0.5000*(PTS-STARTPTS)');
        expect(mockChain.audioFilters).toHaveBeenCalledWith('atempo=2.0000');
    });

    it('reverses video and audio at the absolute speed for a negative speed', async () => {
        await changeSpeed('in.avi', 'out.avi', -2);
        expect(mockChain.videoFilters).toHaveBeenCalledWith('reverse,setpts=0.5000*(PTS-STARTPTS)');
        expect(mockChain.audioFilters).toHaveBeenCalledWith('areverse,atempo=2.0000');
    });

    it('reverses at normal speed for -1', async () => {
        await changeSpeed('in.avi', 'out.avi', -1);
        expect(mockChain.videoFilters).toHaveBeenCalledWith('reverse,setpts=1.0000*(PTS-STARTPTS)');
        expect(mockChain.audioFilters).toHaveBeenCalledWith('areverse,atempo=1.0000');
    });

    it('rejects a speed of 0', async () => {
        await expect(changeSpeed('in.avi', 'out.avi', 0)).rejects.toThrow();
    });
});

describe('frame rate helpers', () => {
    const probe = (rate: string) => ({ streams: [{ codec_type: 'video', r_frame_rate: rate }] });

    it('parses fractional and whole rates', () => {
        expect(parseFrameRate('60000/1001')).toBeCloseTo(59.94, 2);
        expect(parseFrameRate('30')).toBe(30);
        expect(parseFrameRate('0/0')).toBe(0);
        expect(parseFrameRate(undefined)).toBe(0);
    });

    it('picks the highest rate (goggles 30 fps vs fpvDROID 60 fps)', () => {
        expect(highestFrameRate([probe('1000000/33311'), probe('60000/1001')])).toBe('60000/1001');
        expect(highestFrameRate([probe('0/0')])).toBeUndefined();
    });
});

describe('stabilise filters', () => {
    it('quotes paths so colons stay literal and quotes are escaped', () => {
        expect(quoteFilterPath('/tmp/a:b.trf')).toBe("'/tmp/a:b.trf'");
        expect(quoteFilterPath("/tmp/it's.trf")).toBe("'/tmp/it'\\''s.trf'");
    });

    it('detects motion into the transforms file', () => {
        expect(stabiliseDetectFilter('/tmp/t.trf')).toBe("vidstabdetect=shakiness=8:accuracy=15:result='/tmp/t.trf'");
    });

    it('smooths over the given frames with a fixed optimal zoom plus extra zoom', () => {
        expect(stabiliseTransformFilter('/tmp/t.trf', { smoothing: 20, zoom: 5 })).toBe(
            "vidstabtransform=input='/tmp/t.trf':smoothing=20:optzoom=1:zoom=5:interpol=bicubic,unsharp=5:5:0.6:3:3:0.4",
        );
    });

    it.each([
        [{ smoothing: 0, zoom: 0 }],
        [{ smoothing: 1.5, zoom: 0 }],
        [{ smoothing: 15, zoom: -1 }],
    ])('rejects invalid options %j', async (options) => {
        await expect(stabiliseVideo('in.avi', 'out.avi', options)).rejects.toThrow();
    });
});

describe('convertToYouTube', () => {
    let mockChain: any;

    beforeEach(() => {
        mockChain = makeMockChain();
        vi.mocked(ffmpeg).mockReturnValue(mockChain);
    });

    it('converts to limited-range 4:2:0 without scaling by default', () => {
        expect(youTubeFilter()).toBe('scale=out_range=tv,format=yuv420p');
        expect(youTubeFilter({ upscale: false })).toBe('scale=out_range=tv,format=yuv420p');
    });

    it('upscales to at least 1440p with lanczos, never down, in limited range', () => {
        expect(youTubeFilter({ upscale: true })).toBe("scale=-2:'max(ih,1440)':flags=lanczos:out_range=tv,setsar=1,format=yuv420p");
    });

    it('encodes H.264 by default and AV1 when upscaling', () => {
        expect(youTubeVideoOptions()).toEqual(['-c:v libx264', '-crf 23', '-preset medium']);
        expect(youTubeVideoOptions({ upscale: true })).toEqual(['-c:v libsvtav1', '-preset 8', '-crf 40', '-svtav1-params tune=0:film-grain=0']);
    });

    it('passes the filter and rate options to ffmpeg', async () => {
        await convertToYouTube('in.avi', 'out.mp4', { upscale: true });
        const opts: string[] = mockChain.outputOptions.mock.calls.flat(2);
        expect(opts).toEqual(expect.arrayContaining(['-c:v libsvtav1', `-vf ${youTubeFilter({ upscale: true })}`]));
        expect(opts).not.toContain('-c:v libx264');
        expect(mockChain.save).toHaveBeenCalledWith('out.mp4');
    });
});
