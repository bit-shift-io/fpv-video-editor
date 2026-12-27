import { confirm, input } from '@inquirer/prompts';
import chalk from 'chalk';
import * as path from 'path';
import { UPSCALE_HEIGHT } from '../../video-processor';
import { AppContext, defaultContext } from '../../context';
import { browseAndPickFile } from '../../ui';
import { runConvert } from './run';

export async function promptConvert(ctx: AppContext = defaultContext): Promise<void> {
    const file = await browseAndPickFile('Pick a video to convert:', (dir) => ctx.collection.listVideoFiles(dir));
    const info = await ctx.processor.getVideoInfo(path.resolve(file));
    let upscale = true;
    if (info.height >= UPSCALE_HEIGHT) {
        // Already 1440p (e.g. framed at 1440p): nothing to scale, but keep the 1440p AV1 encode.
        console.log(chalk.cyan(`  Already ${info.height}p: encoding for 1440p YouTube, no upscale needed`));
    } else {
        upscale = await confirm({
            message: 'Upscale to 1440p? (YouTube streams 1440p uploads at much higher quality; bigger file, slower encode)',
            default: true,
        });
    }
    const output = await input({ message: 'Output filename (leave blank for auto):' });
    await runConvert(file, output || undefined, upscale, ctx);
}
