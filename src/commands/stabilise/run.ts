import chalk from 'chalk';
import * as path from 'path';
import { AppContext, defaultContext } from '../../context';

export const DEFAULT_SMOOTHING = 15;
export const DEFAULT_ZOOM = 0;

export async function runStabilise(
    file: string,
    smoothing: number = DEFAULT_SMOOTHING,
    zoom: number = DEFAULT_ZOOM,
    output?: string,
    ctx: AppContext = defaultContext,
): Promise<void> {
    const inputPath = path.resolve(file);
    const outputPath = path.resolve(output || file.replace(/\.[^/.]+$/, '') + '_stable.avi');
    const spinner = ctx.ora(chalk.blue(`Stabilising ${path.basename(file)} (smoothing ${smoothing})...`)).start();
    try {
        await ctx.processor.stabiliseVideo(inputPath, outputPath, { smoothing, zoom });
        spinner.succeed(chalk.green(`Successfully stabilised into ${outputPath}`));
    } catch (error: any) {
        spinner.fail(chalk.red(`Stabilisation failed: ${error.message}`));
    }
}
