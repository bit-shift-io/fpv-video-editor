export type FrameRes = 720 | 1080 | 1440;
export const FRAME_RESOLUTIONS: FrameRes[] = [1440, 1080, 720];
export const DEFAULT_FRAME_RES: FrameRes = 1440;

/** Clip scale in percent: 0 = original size, 100 = largest fit, linear in between. */
export const DEFAULT_FRAME_SCALE = 80;

export interface Dimensions {
    width: number;
    height: number;
}

export type FrameSizeResult =
    | { ok: true; output: Dimensions; original: Dimensions; maximum: Dimensions; clip: Dimensions }
    | { ok: false; reason: string };

const OUTPUTS: Record<FrameRes, Dimensions> = {
    720: { width: 1280, height: 720 },
    1080: { width: 1920, height: 1080 },
    1440: { width: 2560, height: 1440 },
};

const floorEven = (n: number) => Math.floor(n / 2) * 2;
const roundEven = (n: number) => Math.round(n / 2) * 2;

export function isValidScale(scale: number): boolean {
    return Number.isFinite(scale) && scale >= 0 && scale <= 100;
}

/**
 * Works out how large a clip is drawn inside a 720p/1080p/1440p frame at the given scale (0–100%).
 * All returned dimensions are even (H.264 requirement).
 */
export function computeFrameSize(clipW: number, clipH: number, res: FrameRes, scale: number): FrameSizeResult {
    const output = OUTPUTS[res];
    if (clipW > output.width || clipH > output.height) {
        return {
            ok: false,
            reason: `Clip is ${clipW}x${clipH}, larger than the ${output.width}x${output.height} output.`,
        };
    }
    const original = { width: floorEven(clipW), height: floorEven(clipH) };
    const fit = Math.min(output.width / clipW, output.height / clipH);
    const maximum = { width: floorEven(clipW * fit), height: floorEven(clipH * fit) };
    const t = scale / 100;
    const clip = {
        width: Math.min(maximum.width, roundEven(original.width + (maximum.width - original.width) * t)),
        height: Math.min(maximum.height, roundEven(original.height + (maximum.height - original.height) * t)),
    };
    return { ok: true, output, original, maximum, clip };
}
