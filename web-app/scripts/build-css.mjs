import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tw = require('@tailwindcss/node');
const oxide = require('@tailwindcss/oxide');

async function buildTailwind() {
  const rootDir = process.cwd();
  const srcCssPath = path.join(rootDir, 'src', 'app', 'tailwind.source.css');
  const outCssPath = path.join(rootDir, 'src', 'app', 'globals.css');

  const inputCss = fs.readFileSync(srcCssPath, 'utf8');

  const compiler = await tw.compile(inputCss, {
    from: srcCssPath,
    base: path.dirname(srcCssPath),
    shouldRewriteUrls: true,
    onDependency: () => {},
    polyfills: tw.Polyfills.All,
  });

  const scanner = new oxide.Scanner({
    sources: [
      {
        base: path.join(rootDir, 'src'),
        pattern: '**/*.{tsx,ts,jsx,js,html}',
        negated: false,
      },
    ],
  });

  const candidates = scanner.scan();
  const built = compiler.build(candidates);
  const optimized = tw.optimize(built, { minify: false }).code;

  fs.writeFileSync(outCssPath, optimized, 'utf8');
  console.log(`[tailwind] Compiled ${candidates.length} candidates -> src/app/globals.css`);
}

buildTailwind().catch((err) => {
  console.error('[tailwind] Build failed:', err);
  process.exit(1);
});
