import { input, number, select } from '@inquirer/prompts';
import chalk from 'chalk';
import * as path from 'path';
import { AppContext, defaultContext } from '../../context';
import { browseAndPickFile } from '../../ui';
import { runFrameVideo } from './run';
import { computeFrameSize, DEFAULT_FRAME_RES, DEFAULT_FRAME_SCALE, FrameRes } from './sizes';

export async function promptFrameVideo(ctx: AppContext = defaultContext): Promise<void> {
    const background = await browseAndPickFile('Pick a background image:', (dir) => ctx.collection.listImageFiles(dir));

    const video = await browseAndPickFile('Pick a clip:', (dir) => ctx.collection.listVideoFiles(dir));
    const info = await ctx.processor.getVideoInfo(path.resolve(video));
    console.log(chalk.cyan(`  Clip resolution: ${info.width}×${info.height}`));

    const res = await select<FrameRes>({
        message: 'Output resolution:',
        default: DEFAULT_FRAME_RES,
        choices: [
            { name: '1440p (2560×1440) — ready for YouTube convert without upscaling', value: 1440 },
            { name: '1080p (1920×1080)', value: 1080 },
            { name: '720p (1280×720)', value: 720 },
        ],
    });

    const result = computeFrameSize(info.width, info.height, res, DEFAULT_FRAME_SCALE);
    if ('reason' in result) {
        console.error(chalk.red(result.reason));
        return;
    }

    const { original, maximum } = result;
    const scale = await number({
        message: `Clip scale % (0 = original ${original.width}×${original.height}, 100 = fill ${maximum.width}×${maximum.height}):`,
        default: DEFAULT_FRAME_SCALE,
        min: 0,
        max: 100,
        step: 'any',
        required: true,
    });

    const output = await input({ message: 'Output filename (leave blank for auto):' });
    await runFrameVideo(video, background, res, scale, output || undefined, ctx);
}
