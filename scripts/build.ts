import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type BuildOptions, type InlineConfig } from 'vite';
import { type BrowserTarget, createManifest } from '../src/platform/manifest.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

function parseArgs(): { target: BrowserTarget; watch: boolean } {
  const args = process.argv.slice(2);
  const rawTarget = args.find((arg) => !arg.startsWith('--')) ?? 'chrome';
  if (rawTarget !== 'chrome' && rawTarget !== 'firefox') {
    throw new Error(`Invalid build target "${rawTarget}". Expected "chrome" or "firefox".`);
  }
  const watch = args.includes('--watch');
  return { target: rawTarget, watch };
}

function readPackageVersion(): string {
  const pkgJson = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8')) as {
    version?: string;
  };
  return pkgJson.version ?? '0.1.0';
}

function copyStaticAssets(outDir: string, target: BrowserTarget): void {
  const iconsSrc = resolve(rootDir, 'public', 'icons');
  const iconsDest = resolve(outDir, 'icons');
  if (existsSync(iconsSrc)) {
    mkdirSync(iconsDest, { recursive: true });
    for (const file of readdirSync(iconsSrc)) {
      copyFileSync(resolve(iconsSrc, file), resolve(iconsDest, file));
    }
  }

  const localesSrc = resolve(rootDir, 'public', '_locales');
  const localesDest = resolve(outDir, '_locales');
  if (existsSync(localesSrc)) {
    cpSync(localesSrc, localesDest, { recursive: true });
  }

  const contentCssSrc = resolve(rootDir, 'src', 'entries', 'content', 'content.css');
  if (existsSync(contentCssSrc)) {
    copyFileSync(contentCssSrc, resolve(outDir, 'content.css'));
  }

  const manifest = createManifest(target, readPackageVersion());
  writeFileSync(resolve(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

async function run(): Promise<void> {
  const { target, watch } = parseArgs();
  const outDir = resolve(rootDir, 'dist', target);

  if (!watch && existsSync(outDir)) {
    rmSync(outDir, { recursive: true, force: true });
  }
  mkdirSync(outDir, { recursive: true });

  const commonConfig = {
    configFile: false,
    logLevel: 'info',
  } satisfies InlineConfig;

  const commonBuild: BuildOptions = {
    outDir,
    emptyOutDir: false,
    sourcemap: watch ? 'inline' : false,
    minify: !watch,
    watch: watch ? {} : null,
  };

  // 1. Build Content Script as a single self-contained IIFE bundle (required for MV3 content_scripts)
  await build({
    ...commonConfig,
    root: rootDir,
    build: {
      ...commonBuild,
      rollupOptions: {
        input: {
          content: resolve(rootDir, 'src/entries/content/index.ts'),
        },
        output: {
          format: 'iife',
          entryFileNames: 'content.js',
          inlineDynamicImports: true,
        },
      },
    },
  });

  // 2. Build Popup UI (HTML + JS + CSS)
  const popupRoot = resolve(rootDir, 'src/entries/popup');
  await build({
    ...commonConfig,
    root: popupRoot,
    base: './',
    build: {
      ...commonBuild,
      rollupOptions: {
        input: {
          popup: resolve(popupRoot, 'popup.html'),
        },
        output: {
          entryFileNames: '[name].js',
          chunkFileNames: 'chunks/[name].js',
          assetFileNames: '[name][extname]',
        },
      },
    },
  });

  // 3. Copy icons, content.css, and write target-specific manifest.json
  copyStaticAssets(outDir, target);
  console.log(`[build:${target}] Extension output ready at ${outDir}`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
