import chalk from 'chalk';
import * as path from 'path';
import { AppContext, defaultContext } from '../../context';
import { browseAndPickFiles } from '../../ui';
import { runImport } from './run';

export async function promptImport(ctx: AppContext = defaultContext): Promise<void> {
    const files = await browseAndPickFiles(
        'Pick videos to import:',
        (dir) => ctx.collection.listVideoFiles(dir).filter(f => path.extname(f).toLowerCase() !== '.avi'),
    );
    if (files.length === 0) {
        console.log(chalk.yellow('  No files selected.'));
        return;
    }
    await runImport(files, ctx);
}
