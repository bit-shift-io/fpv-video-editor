import { describe, it, expect, vi } from 'vitest';
import * as path from 'path';
import { runStabilise } from '../run';
import { makeCtx } from '../../../test-helpers';

describe('runStabilise', () => {
    it('resolves paths and passes smoothing and zoom through', async () => {
        const { ctx } = makeCtx();
        await runStabilise('video.avi', 25, 5, 'out.avi', ctx);
        expect(ctx.processor.stabiliseVideo).toHaveBeenCalledWith(
            path.resolve('video.avi'),
            path.resolve('out.avi'),
            { smoothing: 25, zoom: 5 },
        );
    });

    it('defaults to smoothing 15, no extra zoom and a _stable.avi output', async () => {
        const { ctx } = makeCtx();
        await runStabilise('clip.mp4', undefined, undefined, undefined, ctx);
        expect(ctx.processor.stabiliseVideo).toHaveBeenCalledWith(
            path.resolve('clip.mp4'),
            path.resolve('clip_stable.avi'),
            { smoothing: 15, zoom: 0 },
        );
    });

    it('calls spinner.fail when processor rejects', async () => {
        const { ctx, spinner } = makeCtx();
        vi.mocked(ctx.processor.stabiliseVideo).mockRejectedValue(new Error('boom'));
        await runStabilise('clip.avi', 15, 0, undefined, ctx);
        expect(spinner.fail).toHaveBeenCalled();
    });
});
