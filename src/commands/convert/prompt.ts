import { confirm, input } from '@inquirer/prompts';
import { AppContext, defaultContext } from '../../context';
import { browseAndPickFile } from '../../ui';
import { runConvert } from './run';

export async function promptConvert(ctx: AppContext = defaultContext): Promise<void> {
    const file = await browseAndPickFile('Pick a video to convert:', (dir) => ctx.collection.listVideoFiles(dir));
    const upscale = await confirm({
        message: 'Upscale to 1440p? (YouTube streams 1440p uploads at much higher quality; bigger file, slower encode)',
        default: true,
    });
    const output = await input({ message: 'Output filename (leave blank for auto):' });
    await runConvert(file, output || undefined, upscale, ctx);
}
