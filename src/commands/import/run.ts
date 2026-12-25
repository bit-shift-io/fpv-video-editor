import chalk from 'chalk';
import * as path from 'path';
import { AppContext, defaultContext } from '../../context';

/** Output path for an imported video: same directory and name, `.avi` extension. */
export function importOutputPath(file: string): string {
    return file.replace(/\.[^/.]+$/, '') + '.avi';
}

/**
 * Expands the given files and directories into the videos to import.
 * Directories contribute every non-AVI video they contain (AVIs are already in the working format).
 */
export function resolveImportSources(inputs: string[], ctx: AppContext = defaultContext): string[] {
    const sources: string[] = [];
    for (const input of inputs) {
        const abs = path.resolve(input);
        if (ctx.collection.isDirectory(abs)) {
            for (const f of ctx.collection.listVideoFiles(abs)) {
                if (path.extname(f).toLowerCase() !== '.avi') sources.push(path.resolve(f));
            }
        } else {
            sources.push(abs);
        }
    }
    return [...new Set(sources)];
}

/**
 * Converts videos (e.g. fpvDROID HEVC MP4s) into the MJPEG/PCM AVI working format,
 * writing `<name>.avi` beside each source. Existing outputs are skipped.
 */
export async function runImport(
    inputs: string[],
    ctx: AppContext = defaultContext,
): Promise<void> {
    const sources = resolveImportSources(inputs, ctx);
    if (sources.length === 0) {
        console.log(chalk.yellow('  No videos to import.'));
        return;
    }

    let imported = 0, skipped = 0, failed = 0;
    for (const [i, source] of sources.entries()) {
        const outputPath = importOutputPath(source);
        const label = `[${i + 1}/${sources.length}] ${path.basename(source)}`;

        if (source === outputPath) {
            console.log(chalk.yellow(`  ${label} is already an AVI, skipping.`));
            skipped++;
            continue;
        }
        if (ctx.collection.fileExists(outputPath)) {
            console.log(chalk.yellow(`  ${label}: ${path.basename(outputPath)} already exists, skipping.`));
            skipped++;
            continue;
        }

        const spinner = ctx.ora(chalk.blue(`Importing ${label}...`)).start();
        try {
            await ctx.processor.importVideo(source, outputPath);
            spinner.succeed(chalk.green(`Imported ${label} → ${outputPath}`));
            imported++;
        } catch (error: any) {
            spinner.fail(chalk.red(`Import of ${label} failed: ${error.message}`));
            failed++;
        }
    }

    if (sources.length > 1) {
        console.log(chalk.dim(`  ${imported} imported, ${skipped} skipped, ${failed} failed.`));
    }
}
