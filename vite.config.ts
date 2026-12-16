import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv, type Plugin} from 'vite';

const BUILD_ONLY_DEPS = new Set([
  'vite',
  '@vitejs/plugin-react',
  '@tailwindcss/vite',
]);

function findPackageDir(pkgName: string, searchFromDir: string): string | null {
  let current = searchFromDir;
  while (true) {
    const candidate = path.join(current, 'node_modules', pkgName);
    if (fs.existsSync(path.join(candidate, 'package.json'))) {
      return candidate;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

function readPackageLicenseText(pkgDir: string): string | null {
  const candidates = [
    'LICENSE',
    'LICENSE.md',
    'LICENSE.txt',
    'LICENCE',
    'LICENCE.md',
    'LICENCE.txt',
  ];
  for (const name of candidates) {
    const filePath = path.join(pkgDir, name);
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf-8').trim();
    }
  }
  return null;
}

function collectRuntimeLicenses(rootDir: string): string {
  const rootPkg = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'package.json'), 'utf-8')
  ) as {dependencies?: Record<string, string>};

  const seeds = Object.keys(rootPkg.dependencies ?? {}).filter(
    (name) => !BUILD_ONLY_DEPS.has(name)
  );
  if (!seeds.includes('tailwindcss')) {
    seeds.push('tailwindcss');
  }

  const visited = new Map<
    string,
    {name: string; version: string; license: string; text: string}
  >();

  const visit = (pkgName: string, searchFromDir: string): void => {
    if (visited.has(pkgName)) {
      return;
    }
    const pkgDir = findPackageDir(pkgName, searchFromDir);
    if (!pkgDir) {
      return;
    }
    const pkgJson = JSON.parse(
      fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf-8')
    ) as {
      name?: string;
      version?: string;
      license?: string;
      dependencies?: Record<string, string>;
    };
    const licenseText = readPackageLicenseText(pkgDir);
    visited.set(pkgName, {
      name: pkgJson.name ?? pkgName,
      version: pkgJson.version ?? '',
      license: pkgJson.license ?? 'UNKNOWN',
      text:
        licenseText ??
        `License: ${pkgJson.license ?? 'See package repository'}`,
    });
    for (const dep of Object.keys(pkgJson.dependencies ?? {})) {
      visit(dep, pkgDir);
    }
  };

  for (const seed of seeds) {
    visit(seed, rootDir);
  }

  const sections = Array.from(visited.values())
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) =>
      [
        `Package: ${entry.name}${entry.version ? `@${entry.version}` : ''}`,
        `License: ${entry.license}`,
        '-'.repeat(72),
        entry.text,
      ].join('\n')
    );

  return [
    'THIRD-PARTY SOFTWARE NOTICES AND INFORMATION',
    '========================================================================',
    '',
    'This web application includes the following third-party open source software.',
    '',
    sections.join('\n\n' + '='.repeat(72) + '\n\n'),
    '',
  ].join('\n');
}

function thirdPartyLicensesPlugin(rootDir: string): Plugin {
  const noticeBanner =
    '/*! For license information please see ../THIRD-PARTY-LICENSES.txt */\n';

  return {
    name: 'emit-third-party-licenses',
    apply: 'build',
    generateBundle(_options, bundle): void {
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk' && item.fileName.endsWith('.js')) {
          if (!item.code.startsWith(noticeBanner)) {
            item.code = `${noticeBanner}${item.code}`;
          }
        }
      }
      this.emitFile({
        type: 'asset',
        fileName: 'THIRD-PARTY-LICENSES.txt',
        source: collectRuntimeLicenses(rootDir),
      });
    },
  };
}

export default defineConfig(({command, mode}) => {
  const pkg = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8')
  ) as {version: string};

  const env = loadEnv(mode, process.cwd(), '');
  const extractHostname = (entry: string): string => {
    const trimmed = entry.trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        return new URL(trimmed).hostname;
      } catch {
        // Fallback below
      }
    }
    const hostWithPort = trimmed
      .replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '')
      .split('/')[0];
    if (hostWithPort.startsWith('[')) {
      const endBracket = hostWithPort.indexOf(']');
      return endBracket !== -1
        ? hostWithPort.slice(0, endBracket + 1)
        : hostWithPort;
    }
    return hostWithPort.split(':')[0];
  };

  const rawViteAllowedHosts =
    env.VITE_ALLOWED_HOSTS ?? process.env.VITE_ALLOWED_HOSTS;
  const envAllowedHosts = [
    env.APP_URL ?? process.env.APP_URL,
    ...(rawViteAllowedHosts?.split(',') ?? []),
  ]
    .map((entry) => (entry ? extractHostname(entry) : ''))
    .filter(Boolean);

  const allowedHosts = Array.from(
    new Set(['localhost', '127.0.0.1', '.run.app', ...envAllowedHosts])
  );

  return {
    base: command === 'build' ? './' : '/',
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    plugins: [
      react(),
      tailwindcss(),
      thirdPartyLicensesPlugin(__dirname),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
