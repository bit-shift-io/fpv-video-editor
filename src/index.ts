#!/usr/bin/env ts-node
import { Command } from 'commander';
import { select, Separator } from '@inquirer/prompts';
import chalk from 'chalk';
import { printBanner } from './ui';
import { AppContext, defaultContext } from './context';
import { runJoin, promptJoin } from './commands/join';
import { runConvert, promptConvert } from './commands/convert';
import { runExtract, promptExtract } from './commands/extract';
import { runAudio, promptAudio } from './commands/audio';
import { runSpeed, promptSpeed } from './commands/speed';
import { runFrameVideo, promptFrameVideo } from './commands/frame';
import { DEFAULT_FRAME_RES, DEFAULT_FRAME_SCALE, FRAME_RESOLUTIONS, FrameRes, isValidScale } from './commands/frame/sizes';
import { runImageToVideo, promptImageToVideo } from './commands/image';
import { runBulkExtract, promptBulkExtract } from './commands/bulk-extract';
import { runImport, promptImport } from './commands/import';
import { runStabilise, promptStabilise } from './commands/stabilise';
import { DEFAULT_SMOOTHING, DEFAULT_ZOOM } from './commands/stabilise/run';

// ─── Main interactive loop ────────────────────────────────────────────────────

async function interactiveMode(ctx: AppContext = defaultContext) {
    printBanner();

    while (true) {
        const choices: any[] = [
            { name: 'Import fpvDROID videos', value: 'import' },
            { name: 'Extract clip', value: 'extract' },
            { name: 'Bulk extract clips', value: 'bulk-extract' },
            { name: 'Modify playback speed', value: 'speed' },
            { name: 'Stabilise video', value: 'stabilise' },
            { name: 'Join videos', value: 'join' },
            { name: 'Create video from image', value: 'image' },
            { name: 'Frame video on background', value: 'frame' },
            { name: 'Strip / replace audio', value: 'audio' },
            { name: 'Convert to YouTube format', value: 'convert' },
            new Separator(),
            { name: 'Exit', value: 'exit' },
        ];

        const action = await select({ message: 'What would you like to do?', choices, pageSize: choices.length });

        if (action === 'exit') {
            console.log(chalk.dim('\n  Goodbye!\n'));
            break;
        }

        console.log();

        if (action === 'import') await promptImport(ctx);
        else if (action === 'join') await promptJoin(ctx);
        else if (action === 'extract') await promptExtract(ctx);
        else if (action === 'speed') await promptSpeed(ctx);
        else if (action === 'stabilise') await promptStabilise(ctx);
        else if (action === 'image') await promptImageToVideo(ctx);
        else if (action === 'frame') await promptFrameVideo(ctx);
        else if (action === 'convert') await promptConvert(ctx);
        else if (action === 'audio') await promptAudio(ctx);
        else if (action === 'bulk-extract') await promptBulkExtract(ctx);

        console.log();
    }
}

// ─── CLI mode (unchanged behaviour when args are supplied) ───────────────────

const program = new Command();

program
    .name('fpv-editor')
    .description('A CLI tool for processing FPV videos for YouTube')
    .version('1.0.0');

program
    .command('import')
    .description('Convert videos (e.g. fpvDROID MP4s) to the MJPEG/PCM AVI working format')
    .argument('<paths...>', 'Video files and/or directories (directories import every non-AVI video)')
    .action(async (paths) => {
        await runImport(paths);
    });

program
    .command('join')
    .description('Join all AVI files in a directory into a single file')
    .argument('<directory>', 'Directory containing AVI files')
    .option('-o, --output <filename>', 'Output filename', 'joined_video.avi')
    .action(async (directory, options) => {
        await runJoin(directory, options.output);
    });

program
    .command('convert')
    .description('Convert AVI to YouTube-ready MP4 format')
    .argument('<file>', 'Input AVI file')
    .option('-u, --upscale', 'Upscale to 1440p so YouTube streams it at higher quality')
    .option('-o, --output <filename>', 'Output filename (default: <name>_yt.mp4, or <name>_yt1440.mp4 with --upscale)')
    .action(async (file, options) => {
        await runConvert(file, options.output, Boolean(options.upscale));
    });

program
    .command('extract')
    .description('Extract a sub-clip between a start and end time')
    .argument('<file>', 'Input video file')
    .argument('<start>', 'Start time (HH:MM:SS, MM:SS, or seconds)')
    .argument('<end>', 'End time   (HH:MM:SS, MM:SS, or seconds)')
    .option('-o, --output <filename>', 'Output filename (default: auto-named)')
    .action(async (file, start, end, options) => {
        await runExtract(file, start, end, options.output);
    });

program
    .command('audio')
    .description('Strip or replace audio in a video file')
    .argument('<file>', 'Input video file')
    .option('-o, --output <filename>', 'Output filename')
    .option('-r, --replace <music...>', 'Replace with these audio file(s)')
    .action(async (file, options) => {
        await runAudio(file, options.output, options.replace);
    });

program
    .command('speed')
    .description('Change playback speed of a video')
    .argument('<file>', 'Input video file')
    .argument('<factor>', 'Speed factor (e.g. 0.5, 2.0)')
    .option('-o, --output <filename>', 'Output filename')
    .action(async (file, factor, options) => {
        await runSpeed(file, parseFloat(factor), options.output);
    });

program
    .command('stabilise')
    .description('Smooth out shaky motion by tracking the picture between frames (crops slightly)')
    .argument('<file>', 'Input video file')
    .option('-s, --smoothing <frames>', 'Frames to smooth the camera path over (higher is smoother, crops more)', String(DEFAULT_SMOOTHING))
    .option('-z, --zoom <percent>', 'Extra zoom on top of what hides the borders', String(DEFAULT_ZOOM))
    .option('-o, --output <filename>', 'Output filename (default: <name>_stable.avi)')
    .action(async (file, options) => {
        const smoothing = Number(options.smoothing);
        const zoom = Number(options.zoom);
        if (!Number.isInteger(smoothing) || smoothing < 1) {
            console.error(chalk.red(`--smoothing must be a whole number, 1 or more, got "${options.smoothing}"`));
            process.exitCode = 1;
            return;
        }
        if (!Number.isFinite(zoom) || zoom < 0) {
            console.error(chalk.red(`--zoom must be 0 or more, got "${options.zoom}"`));
            process.exitCode = 1;
            return;
        }
        await runStabilise(file, smoothing, zoom, options.output);
    });

program
    .command('frame')
    .description('Place a clip centred over a background image at 720p, 1080p or 1440p')
    .argument('<video>', 'Input video file')
    .argument('<background>', 'Background image')
    .option('--res <res>', 'Output resolution: 720, 1080 or 1440', String(DEFAULT_FRAME_RES))
    .option('--scale <percent>', 'Clip scale: 0 = original size, 100 = largest fit', String(DEFAULT_FRAME_SCALE))
    .option('-o, --output <filename>', 'Output filename')
    .action(async (video, background, options) => {
        const res = Number(options.res);
        if (!FRAME_RESOLUTIONS.includes(res as FrameRes)) {
            console.error(chalk.red(`--res must be one of ${FRAME_RESOLUTIONS.join(', ')}, got "${options.res}"`));
            process.exitCode = 1;
            return;
        }
        const scale = Number(options.scale);
        if (!isValidScale(scale)) {
            console.error(chalk.red(`--scale must be a number from 0 to 100, got "${options.scale}"`));
            process.exitCode = 1;
            return;
        }
        await runFrameVideo(video, background, res as FrameRes, scale, options.output);
    });

program
    .command('bulk-extract')
    .description('Extract multiple clips from a bulk text file')
    .argument('<file>', 'Path to bulk text file')
    .action(async (file) => {
        await runBulkExtract(file);
    });

program
    .command('image')
    .description('Create a video from a static image (PNG or JPEG)')
    .argument('<file>', 'Input image file (PNG or JPEG)')
    .argument('<duration>', 'Duration in seconds (e.g. 5, 10.5)')
    .option('-o, --output <filename>', 'Output filename')
    .action(async (file, duration, options) => {
        await runImageToVideo(file, parseFloat(duration), options.output);
    });

// ─── Entry point ─────────────────────────────────────────────────────────────

const hasSubCommand = process.argv.slice(2).length > 0;

if (hasSubCommand) {
    program.parse(process.argv);
} else {
    interactiveMode();
}
