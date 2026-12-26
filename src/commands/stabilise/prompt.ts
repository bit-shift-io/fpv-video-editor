import { input } from '@inquirer/prompts';
import { AppContext, defaultContext } from '../../context';
import { browseAndPickFile } from '../../ui';
import { DEFAULT_SMOOTHING, DEFAULT_ZOOM, runStabilise } from './run';

export async function promptStabilise(ctx: AppContext = defaultContext): Promise<void> {
    const file = await browseAndPickFile('Pick a video to stabilise:', (dir) => ctx.collection.listVideoFiles(dir));

    const smoothing = await input({
        message: 'Smoothing in frames (higher is smoother but crops more; 10-30 suits FPV):',
        default: String(DEFAULT_SMOOTHING),
        validate: (v) => /^\d+$/.test(v.trim()) && Number(v) >= 1 ? true : 'Please enter a whole number, 1 or more',
    });

    const zoom = await input({
        message: 'Extra zoom in percent (0 = just enough to hide the borders):',
        default: String(DEFAULT_ZOOM),
        validate: (v) => {
            const n = Number(v);
            return v.trim() !== '' && Number.isFinite(n) && n >= 0 ? true : 'Please enter 0 or more';
        },
    });

    const output = await input({ message: 'Output filename (leave blank for auto):' });
    await runStabilise(file, Number(smoothing), Number(zoom), output || undefined, ctx);
}
