import { describe, it, expect, vi } from 'vitest';
import * as path from 'path';
import { runImport, importOutputPath } from '../run';
import { makeCtx } from '../../../test-helpers';

describe('importOutputPath', () => {
    it('swaps the extension for .avi', () => {
        expect(importOutputPath('/data/fpvDROID-1.mp4')).toBe('/data/fpvDROID-1.avi');
    });
});

describe('runImport', () => {
    it('imports a single file to <name>.avi beside it, with absolute paths', async () => {
        const { ctx } = makeCtx();
        await runImport(['data/clip.mp4'], ctx);
        expect(ctx.processor.importVideo).toHaveBeenCalledWith(
            path.resolve('data/clip.mp4'),
            path.resolve('data/clip.avi'),
        );
    });

    it('expands a directory to its non-AVI videos', async () => {
        const { ctx } = makeCtx();
        const dir = path.resolve('data');
        vi.mocked(ctx.collection.isDirectory).mockImplementation(p => p === dir);
        vi.mocked(ctx.collection.listVideoFiles).mockReturnValue([
            path.join(dir, 'a.mp4'),
            path.join(dir, 'PICT0001.AVI'),
            path.join(dir, 'b.mp4'),
        ]);
        await runImport(['data'], ctx);
        expect(ctx.processor.importVideo).toHaveBeenCalledTimes(2);
        expect(ctx.processor.importVideo).toHaveBeenCalledWith(path.join(dir, 'a.mp4'), path.join(dir, 'a.avi'));
        expect(ctx.processor.importVideo).toHaveBeenCalledWith(path.join(dir, 'b.mp4'), path.join(dir, 'b.avi'));
    });

    it('skips files whose output already exists', async () => {
        const { ctx } = makeCtx();
        vi.mocked(ctx.collection.fileExists).mockReturnValue(true);
        await runImport(['clip.mp4'], ctx);
        expect(ctx.processor.importVideo).not.toHaveBeenCalled();
    });

    it('skips a source that is already an AVI', async () => {
        const { ctx } = makeCtx();
        await runImport(['clip.avi'], ctx);
        expect(ctx.processor.importVideo).not.toHaveBeenCalled();
    });

    it('continues with the next file after a failure', async () => {
        const { ctx, spinner } = makeCtx();
        vi.mocked(ctx.processor.importVideo)
            .mockRejectedValueOnce(new Error('decode failed'))
            .mockResolvedValueOnce(undefined);
        await runImport(['a.mp4', 'b.mp4'], ctx);
        expect(spinner.fail).toHaveBeenCalledTimes(1);
        expect(spinner.succeed).toHaveBeenCalledTimes(1);
        expect(ctx.processor.importVideo).toHaveBeenCalledTimes(2);
    });
});
