import { describe, it, expect } from 'vitest';
import { computeFrameSize, isValidScale } from '../sizes';

describe('computeFrameSize', () => {
    it.each([
        [720, 0, [640, 480]],
        [720, 50, [800, 600]],
        [720, 100, [960, 720]],
        [1080, 50, [1040, 780]],
        [1080, 100, [1440, 1080]],
        [1440, 0, [640, 480]],
        [1440, 80, [1664, 1248]],
        [1440, 100, [1920, 1440]],
    ] as const)('draws a 640x480 clip at %ip, %i%% as %j', (res, scale, [w, h]) => {
        const result = computeFrameSize(640, 480, res, scale);
        expect(result).toMatchObject({
            ok: true,
            output: { width: (res * 16) / 9, height: res },
            clip: { width: w, height: h },
        });
    });

    it('makes every dimension even for an odd-sized clip', () => {
        expect(computeFrameSize(641, 361, 720, 0)).toMatchObject({ clip: { width: 640, height: 360 } });
        expect(computeFrameSize(641, 361, 720, 50)).toMatchObject({ clip: { width: 960, height: 540 } });
        expect(computeFrameSize(641, 361, 720, 100)).toMatchObject({ clip: { width: 1278, height: 720 } });
    });

    it.each([
        ['width', 1300, 600],
        ['height', 1000, 800],
    ])('rejects a clip too large in %s for 720p', (_dim, w, h) => {
        expect(computeFrameSize(w, h, 720, 80)).toEqual({
            ok: false,
            reason: `Clip is ${w}x${h}, larger than the 1280x720 output.`,
        });
    });
});

describe('isValidScale', () => {
    it.each([[0, true], [80, true], [100, true], [-1, false], [101, false], [NaN, false]])('%d -> %s', (s, ok) => {
        expect(isValidScale(s)).toBe(ok);
    });
});
