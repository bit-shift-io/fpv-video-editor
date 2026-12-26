import chalk from 'chalk';
import * as path from 'path';
import { AppContext, defaultContext } from '../../context';

export async function runConvert(
    file: string,
    output?: string,
    upscale: boolean = false,
    ctx: AppContext = defaultContext,
): Promise<void> {
    const inputPath = path.resolve(file);
    const outputPath = path.resolve(output || file.replace(/\.[^/.]+$/, '') + (upscale ? '_yt1440.mp4' : '_yt.mp4'));
    const spinner = ctx.ora(chalk.blue(`Converting ${path.basename(file)} to YouTube format${upscale ? ' (1440p upscale)' : ''}...`)).start();
    try {
        await ctx.processor.convertToYouTube(inputPath, outputPath, { upscale });
        spinner.succeed(chalk.green(`Successfully converted to ${outputPath}`));
    } catch (error: any) {
        spinner.fail(chalk.red(`Conversion failed: ${error.message}`));
    }
}
