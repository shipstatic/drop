import { validateFiles } from '@shipstatic/ship';
import { FileValidationStatus } from '@shipstatic/types';
import { describe, expect, it, vi } from 'vitest';
import { type DropOutcome, detectSourceName, processFiles } from '../src/process';
import type { DropStatus } from '../src/types';
import {
  builtSite,
  file,
  fileAt,
  GENEROUS_LIMITS,
  heldZip,
  PLATFORM_LIMITS,
  zipOf,
} from './fixtures/builders';

/**
 * The pipeline runs against the REAL Ship functions throughout — `validateFiles`,
 * `sitePaths` and `optimizeDeployPaths` are pure, so there is nothing to fake.
 * Only `PlatformLimits` is injected, which is the whole point of the pipeline
 * taking limits rather than a client.
 */
const run = (files: File[], limits = GENEROUS_LIMITS) => processFiles(files, { limits });

/** Ready files are a derivation of the outcome, not a second field on it. */
const ready = (outcome: DropOutcome) =>
  outcome.files.filter((f) => f.status === FileValidationStatus.READY);

describe('detectSourceName', () => {
  it('uses the ZIP name without its extension for a lone archive', () => {
    expect(detectSourceName([file('My Site.ZIP', '', 'application/zip')])).toBe('My Site');
  });

  it('uses the root folder for a folder drop', () => {
    expect(detectSourceName([fileAt('dist/index.html'), fileAt('dist/app.js')])).toBe('dist');
  });

  it('uses the filename for one loose file', () => {
    expect(detectSourceName([file('index.html')])).toBe('index.html');
  });

  it('has no one name for several loose files, a ZIP among them or not', () => {
    expect(detectSourceName([file('a.html'), file('b.css')])).toBe('');
    expect(detectSourceName([file('a.zip', '', 'application/zip'), file('b.html')])).toBe('');
  });

  it('is empty for no files', () => {
    expect(detectSourceName([])).toBe('');
  });
});

describe('processFiles — happy path', () => {
  it('accepts a built site and reports every file ready', async () => {
    const outcome = await run(builtSite());

    expect(outcome.phase).toBe('ready');
    expect(outcome.needsBuild).toBe(false);
    expect(ready(outcome)).toHaveLength(2);
    expect(outcome.files.every((f) => f.status === FileValidationStatus.READY)).toBe(true);
    expect(outcome.status.title).toBe('Ready');
    expect(outcome.status.details).toBe('2 files ready');
    expect(outcome.status.warnings).toBeUndefined();
  });

  it('pluralizes a single file', async () => {
    const outcome = await run([fileAt('index.html', '<html>', 'text/html')]);
    expect(outcome.status.details).toBe('1 file ready');
  });

  it('strips the common prefix by default', async () => {
    const outcome = await run(builtSite('my-site'));
    expect(outcome.files.map((f) => f.path).sort()).toEqual(['app.js', 'index.html']);
  });

  it('reports the source name on the outcome', async () => {
    expect((await run(builtSite('dist'))).sourceName).toBe('dist');
  });
});

describe('processFiles — ZIP input', () => {
  it('extracts a lone ZIP and validates its contents', async () => {
    const outcome = await run([zipOf({ 'index.html': '<html>hi</html>', 'app.js': 'x' })]);

    expect(outcome.phase).toBe('ready');
    expect(outcome.sourceName).toBe('my-site');
    expect(outcome.files.map((f) => f.path).sort()).toEqual(['app.js', 'index.html']);
  });

  it('strips the archive root folder', async () => {
    const outcome = await run([zipOf({ 'dist/index.html': '<html>', 'dist/app.js': 'x' })]);
    expect(outcome.files.map((f) => f.path).sort()).toEqual(['app.js', 'index.html']);
  });

  it('treats ZIPs as ordinary files when several files are dropped', async () => {
    const outcome = await run([
      fileAt('index.html', '<html>', 'text/html'),
      zipOf({ 'inner.html': 'x' }, 'bundle.zip'),
    ]);

    expect(outcome.phase).toBe('ready');
    expect(outcome.files.map((f) => f.path).sort()).toEqual(['bundle.zip', 'index.html']);
  });

  it('says an archive it could not open is that, and judges no site', async () => {
    const outcome = await run([file('broken.zip', 'not an archive', 'application/zip')]);

    expect(outcome.phase).toBe('error');
    expect(outcome.status).toEqual({
      title: "Couldn't prepare the files",
      details: "We couldn't open broken.zip. It may be damaged, or not a ZIP file.",
    });
    expect(outcome.files).toEqual([]);
  });

  it('warns about per-entry extraction errors without failing the drop', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outcome = await run([zipOf({ '../..': 'x', 'index.html': '<html>' })]);

    expect(outcome.phase).toBe('ready');
    expect(warn).toHaveBeenCalledWith('ZIP extraction errors:', ['Skipped invalid path: ../..']);
  });
});

describe('processFiles — entry point', () => {
  // The rule and its sentence are the platform's deploy rules, through Ship's
  // `validateFiles`, so drop says what the API and the CLI say.
  it('rejects a built site with no index.html', async () => {
    const outcome = await run([fileAt('app.js', 'x', 'text/javascript')]);

    expect(outcome.phase).toBe('error');
    expect(outcome.status.title).toBe("Can't publish this");
    expect(outcome.status.details).toBe(
      "There's no index.html at the top of your site. It's the page visitors see first, so your site needs one. To publish a file on its own, like an image or a PDF, add a small index.html that links to it.",
    );
    expect(outcome.files.every((f) => f.status === FileValidationStatus.VALIDATION_FAILED)).toBe(
      true,
    );
    expect(outcome.status.title).toBe("Can't publish this");
  });

  it.each([
    ['dropped by itself', () => [file('menu.html', '<html>', 'text/html')], 'menu.html'],
    ['in a ZIP', () => [zipOf({ 'menu.html': '<html>', 'style.css': 'p{}' }, 'sale.zip')], 'sale'],
  ])('takes a site whose only page has another name: %s', async (_how, files, sourceName) => {
    const outcome = await run(files());

    expect(outcome.phase).toBe('ready');
    expect(outcome.files.map((f) => f.path)).toContain('index.html');
    expect(outcome.sourceName).toBe(sourceName);
    // Nothing is said about it.
    expect(outcome.status.warnings).toBeUndefined();
  });

  it('leaves the choice between several pages to the person', async () => {
    const outcome = await run([fileAt('menu.html', '<html>'), fileAt('about.html', '<html>')]);

    expect(outcome.phase).toBe('error');
    expect(outcome.files.map((f) => f.path)).toEqual(['menu.html', 'about.html']);
  });

  it('never renames a page of a project to be built', async () => {
    const outcome = await run([fileAt('package.json', '{}'), fileAt('app.html', '<html>')]);

    expect(outcome.needsBuild).toBe(true);
    expect(outcome.files.map((f) => f.path)).toContain('app.html');
  });

  it('rejects index.html that is not at the root of a built site', async () => {
    // No common prefix to strip here, so `docs/` survives and the entry point is
    // genuinely nested.
    const outcome = await run([
      fileAt('docs/index.html', '<html>', 'text/html'),
      fileAt('readme.md', '#', 'text/markdown'),
    ]);
    expect(outcome.phase).toBe('error');
    expect(outcome.status.details).toBe(
      "There's no index.html at the top of your site. It's the page visitors see first, so your site needs one. There's one in docs/. If that's your site, publish that folder instead.",
    );
  });

  it('lists the missing home page beside the files it refuses', async () => {
    const outcome = await run([
      fileAt('payload.exe', 'MZ'),
      fileAt('about.html', '<html>'),
      fileAt('menu.html', '<html>'),
    ]);

    expect(outcome.status.details).toBe('2 things to fix');
    expect(outcome.status.errors).toEqual([
      'File "payload.exe" has an extension that is not allowed.',
      "There's no index.html at the top of your site. It's the page visitors see first, so your site needs one. If one of your pages is the main one, put it at the top and name it index.html.",
    ]);
  });

  it('says there is nothing to publish when everything was filtered away', async () => {
    const outcome = await run([fileAt('.DS_Store', 'junk')]);

    expect(outcome.phase).toBe('error');
    expect(outcome.status.details).toBe('There are no files to publish.');
    expect(outcome.files).toEqual([]);
  });
});

describe('processFiles — a lone text file', () => {
  const PAGE = '<!doctype html><title>Menu</title><h1>Hi</h1>';

  it('publishes the page it holds, under the name the person gave the file', async () => {
    const outcome = await run([file('index.html.txt', PAGE)]);
    expect(outcome.phase).toBe('ready');
    expect(outcome.sourceName).toBe('index.html.txt');
    expect(outcome.files.map((f) => [f.path, f.file.name])).toEqual([
      ['index.html', 'index.html.txt'],
    ]);
  });

  it('stays a text file beside other files, or when it holds no page', async () => {
    const beside = await run([file('index.html', '<html>'), file('page.txt', PAGE)]);
    expect(beside.files.map((f) => f.path)).toEqual(['index.html', 'page.txt']);

    const words = await run([file('notes.txt', 'see you at 5')]);
    expect(words.phase).toBe('error');
    expect(words.files.map((f) => f.path)).toEqual(['notes.txt']);
  });

  it('is refused for its size without being read', async () => {
    const huge = file('menu.txt', PAGE);
    huge.text = () => Promise.reject(new Error('read'));
    const outcome = await processFiles([huge], { limits: { ...GENEROUS_LIMITS, maxFileSize: 10 } });
    expect(outcome.status.title).toBe("Can't publish this");
  });
});

describe('processFiles — junk filtering', () => {
  it('drops junk files and keeps real ones', async () => {
    const outcome = await run([
      fileAt('index.html', '<html>', 'text/html'),
      fileAt('.DS_Store', 'junk'),
      fileAt('__MACOSX/._index.html', 'junk'),
    ]);

    expect(outcome.phase).toBe('ready');
    expect(outcome.files.map((f) => f.path)).toEqual(['index.html']);
  });

  it.each([
    ['a .DS_Store', '.DS_Store'],
    ["an unpacked archive's __MACOSX", '__MACOSX/site/._index.html'],
  ])('takes a site that sits one folder down with %s beside it', async (_what, junk) => {
    // The folder a terminal deploy takes too: Ship names both.
    const outcome = await run([
      fileAt('site/index.html', '<html>', 'text/html'),
      fileAt('site/app.js', '1'),
      fileAt(junk, 'junk'),
    ]);

    expect(outcome.phase).toBe('ready');
    expect(outcome.files.map((f) => f.path)).toEqual(['index.html', 'app.js']);
  });

  it('takes a dropped folder whose own name starts with a dot', async () => {
    const outcome = await run([
      fileAt('.output/index.html', '<html>', 'text/html'),
      fileAt('.output/app.js', '1'),
    ]);

    expect(outcome.phase).toBe('ready');
    expect(outcome.files.map((f) => f.path)).toEqual(['index.html', 'app.js']);
  });

  it('refuses a file whose name is too long, in words: it is not junk', async () => {
    const long = `${'a'.repeat(256)}.js`;
    const outcome = await run([fileAt('index.html', '<html>', 'text/html'), fileAt(long, '1')]);

    expect(outcome.phase).toBe('error');
    expect(outcome.status.details).toContain("can't be published");
  });

  it('keeps .well-known, which is a legitimate root path', async () => {
    const outcome = await run([
      fileAt('index.html', '<html>', 'text/html'),
      fileAt('.well-known/security.txt', 'Contact: x'),
    ]);

    expect(outcome.files.map((f) => f.path).sort()).toEqual([
      '.well-known/security.txt',
      'index.html',
    ]);
  });
});

describe('processFiles — unbuilt projects', () => {
  const sourceProject = () => [
    fileAt('my-app/package.json', '{"name":"x"}'),
    fileAt('my-app/index.html', '<html>', 'text/html'),
    fileAt('my-app/src/main.js', 'x', 'text/javascript'),
  ];

  it('detects a project needing a build and skips deploy validation', async () => {
    const outcome = await run(sourceProject());

    expect(outcome.phase).toBe('ready');
    expect(outcome.needsBuild).toBe(true);
    expect(outcome.status.details).toBe("3 files ready. We'll build the project.");
    expect(outcome.files.every((f) => f.status === FileValidationStatus.READY)).toBe(true);
  });

  it('strips node_modules handed over by the folder picker', async () => {
    const outcome = await run([
      ...sourceProject(),
      fileAt('my-app/node_modules/react/index.js', 'x'),
      fileAt('my-app/node_modules/.pnpm/lodash@4/node_modules/lodash/index.js', 'x'),
    ]);

    expect(outcome.needsBuild).toBe(true);
    expect(outcome.files.some((f) => f.path.includes('node_modules'))).toBe(false);
    expect(outcome.files).toHaveLength(3);
  });

  it('strips node_modules given with Windows separators', async () => {
    const outcome = await run([
      ...sourceProject(),
      fileAt('my-app\\node_modules\\react\\index.js', 'x'),
    ]);
    expect(outcome.files.some((f) => f.path.includes('node_modules'))).toBe(false);
  });

  it('sends the dot files a build reads and the empty files it imports', async () => {
    const outcome = await run([
      ...sourceProject(),
      fileAt('my-app/.npmrc', 'legacy-peer-deps=true'),
      fileAt('my-app/.vitepress/config.mts', 'export default {}'),
      fileAt('my-app/.yarnrc.yml', 'nodeLinker: node-modules'),
      fileAt('my-app/src/App.css', ''),
    ]);

    expect(outcome.phase).toBe('ready');
    expect(outcome.files.map((f) => f.path).sort()).toEqual([
      '.npmrc',
      '.vitepress/config.mts',
      '.yarnrc.yml',
      'index.html',
      'package.json',
      'src/App.css',
      'src/main.js',
    ]);
    expect(outcome.files.every((f) => f.status === FileValidationStatus.READY)).toBe(true);
    expect(outcome.status.details).toBe("7 files ready. We'll build the project.");
  });

  it("leaves behind what the project's .gitignore lists, an old build first", async () => {
    const outcome = await run([
      ...sourceProject(),
      fileAt('my-app/.gitignore', 'node_modules\ndist\n'),
      fileAt('my-app/dist/index.html', '<html>old</html>', 'text/html'),
      fileAt('my-app/dist/assets/app.js', 'old'),
    ]);

    expect(outcome.phase).toBe('ready');
    expect(outcome.files.map((f) => f.path).sort()).toEqual([
      '.gitignore',
      'index.html',
      'package.json',
      'src/main.js',
    ]);
    expect(outcome.status.details).toBe("4 files ready. We'll build the project.");
  });

  it("honours a ZIP's .gitignore", async () => {
    const outcome = await run([
      zipOf({
        'my-app/.gitignore': 'dist\n',
        'my-app/package.json': '{}',
        'my-app/src/main.js': 'x',
        'my-app/dist/index.html': '<html>',
      }),
    ]);

    expect(outcome.files.map((f) => f.path).sort()).toEqual([
      '.gitignore',
      'package.json',
      'src/main.js',
    ]);
  });

  it('serves a built site as dropped, whatever a .gitignore in it says', async () => {
    const outcome = await run([
      fileAt('site/.gitignore', 'drafts/\n'),
      fileAt('site/index.html', '<html>', 'text/html'),
      fileAt('site/drafts/post.html', '<html>', 'text/html'),
    ]);

    expect(outcome.needsBuild).toBe(false);
    expect(outcome.files.map((f) => f.path).sort()).toEqual(['drafts/post.html', 'index.html']);
  });

  // Astro, Next.js, SvelteKit and Eleventy have no index.html until they are
  // built, so a project's source is never held to the entry-point rule.
  const astroProject = (root: string) => [
    fileAt(`${root}/package.json`, '{"scripts":{"build":"astro build"}}'),
    fileAt(`${root}/astro.config.mjs`, 'export default {}'),
    fileAt(`${root}/src/pages/index.astro`, '<h1>hi</h1>'),
  ];

  it('builds a project that has no index.html until it is built', async () => {
    const outcome = await run(astroProject('my-site'));

    expect(outcome.phase).toBe('ready');
    expect(outcome.needsBuild).toBe(true);
    expect(outcome.status.details).toBe("3 files ready. We'll build the project.");
    expect(outcome.files.map((f) => f.path).sort()).toEqual([
      'astro.config.mjs',
      'package.json',
      'src/pages/index.astro',
    ]);
  });

  it('builds the same project from a GitHub ZIP, which carries no build output', async () => {
    const outcome = await run([
      zipOf({
        'my-site-main/package.json': '{"scripts":{"build":"astro build"}}',
        'my-site-main/astro.config.mjs': 'export default {}',
        'my-site-main/src/pages/index.astro': '<h1>hi</h1>',
      }),
    ]);

    expect(outcome.phase).toBe('ready');
    expect(outcome.needsBuild).toBe(true);
    expect(outcome.files).toHaveLength(3);
  });

  it('does not skip deploy validation for a built site', async () => {
    const outcome = await run(builtSite());
    expect(outcome.needsBuild).toBe(false);
  });
});

describe('processFiles — limit validation', () => {
  it('fails the whole set atomically when one file is too large', async () => {
    const outcome = await run(
      [fileAt('index.html', '<html>', 'text/html'), fileAt('big.txt', 'x'.repeat(200))],
      { ...PLATFORM_LIMITS, maxFileSize: 100 },
    );

    expect(outcome.phase).toBe('error');
    expect(outcome.status.title).toBe("Can't publish this");
    // One issue is the message itself, with no list beneath it.
    expect(outcome.status.details).toContain('big.txt');
    expect(outcome.status.errors).toBeUndefined();
    expect(outcome.files.every((f) => f.status === FileValidationStatus.VALIDATION_FAILED)).toBe(
      true,
    );
    expect(ready(outcome)).toEqual([]);
  });

  it("shows Ship's sentences verbatim, under a plain heading, and prefixes nothing", async () => {
    // The SDK is where a refusal is worded; drop delivers it and adds no
    // words. A prefixed path would name the file twice, since the sentence
    // already carries it. Two refused files, so the list is a breakdown.
    const limits = { ...PLATFORM_LIMITS, maxFileSize: 100 };
    const files = [
      fileAt('index.html', '<html>', 'text/html'),
      fileAt('big.txt', 'x'.repeat(200)),
      fileAt('payload.exe', 'MZ'),
    ];
    const outcome = await run(files, limits);

    const { errors } = validateFiles(
      files.map((f) => ({ name: f.name, size: f.size })),
      limits,
    );
    expect(outcome.status.title).toBe("Can't publish this");
    expect(outcome.status.details).toBe('2 things to fix');
    expect(outcome.status.errors).toEqual(errors.map((e) => e.message));
    expect(outcome.status.errors).toEqual([
      'File "big.txt" is too large. Maximum 100 Bytes allowed.',
      'File "payload.exe" has an extension that is not allowed.',
    ]);
  });

  it('says one refusal as the message itself, a set-level one included', async () => {
    // "1 file refused" would be false of a refusal about the set: the total
    // or the count names no file. One issue is the sentence, with no list.
    const outcome = await run(
      [fileAt('index.html', '<html>', 'text/html'), fileAt('a.txt', 'x'.repeat(60))],
      { ...PLATFORM_LIMITS, maxFileSize: 100, maxTotalSize: 64 },
    );
    expect(outcome.status.title).toBe("Can't publish this");
    expect(outcome.status.details).toBe('Files add up to 66 Bytes. Maximum 64 Bytes allowed.');
    expect(outcome.status.errors).toBeUndefined();
  });

  it('rejects a blocked extension', async () => {
    const outcome = await run([
      fileAt('index.html', '<html>', 'text/html'),
      fileAt('payload.exe', 'MZ'),
    ]);

    expect(outcome.phase).toBe('error');
    expect(outcome.status.details).toContain('payload.exe');
  });

  it('excludes empty files as warnings while staying ready', async () => {
    const outcome = await run([
      fileAt('index.html', '<html>', 'text/html'),
      fileAt('empty.txt', ''),
    ]);

    expect(outcome.phase).toBe('ready');
    expect(ready(outcome).map((f) => f.path)).toEqual(['index.html']);
    expect(outcome.status.details).toBe('1 file ready (1 empty file excluded)');
    // A warning is Ship's sentence verbatim too, with no prefix.
    expect(outcome.status.warnings).toEqual(['File "empty.txt" is empty, so it is excluded.']);
  });

  it('refuses a site whose every file is empty: nothing is left to publish', async () => {
    const outcome = await run([fileAt('index.html', '')]);

    expect(outcome.phase).toBe('error');
    expect(outcome.status.details).toBe('There are no files to publish.');
    expect(ready(outcome)).toEqual([]);
  });

  it('says an empty index.html is empty, never missing', async () => {
    const outcome = await run([fileAt('index.html', ''), fileAt('app.js', 'run()')]);

    expect(outcome.phase).toBe('error');
    expect(outcome.status.details).toBe(
      "The index.html at the top of your site is empty. It's the page visitors see first, so it needs content.",
    );
  });

  it('reports an empty input set as a validation failure', async () => {
    const outcome = await run([]);
    expect(outcome.phase).toBe('error');
    expect(outcome.status.title).toBe("Can't publish this");
  });

  it('enforces the file-count cap', async () => {
    const files = [
      fileAt('index.html', '<html>', 'text/html'),
      fileAt('a.js', 'x'),
      fileAt('b.js', 'x'),
    ];
    const outcome = await run(files, { ...PLATFORM_LIMITS, maxFilesCount: 2 });
    expect(outcome.phase).toBe('error');
  });

  it('enforces the total-size cap', async () => {
    const outcome = await run(
      [fileAt('index.html', 'x'.repeat(60)), fileAt('app.js', 'x'.repeat(60))],
      { ...PLATFORM_LIMITS, maxTotalSize: 100 },
    );
    expect(outcome.phase).toBe('error');
  });

  it('reports the FULL deploy path in the refusal, not the basename', async () => {
    // The pipeline sends `{ name: path }` to the validator. A basename-only
    // projection would still fail this file, but would name it "payload.exe"
    // with no indication of where it lives — and would validate a different
    // string than the platform does server-side.
    const outcome = await run([
      fileAt('site/index.html', '<html>', 'text/html'),
      fileAt('site/vendor/payload.exe', 'MZ'),
    ]);

    expect(outcome.phase).toBe('error');
    expect(outcome.status.details).toContain('vendor/payload.exe');
  });
});

describe('processFiles — status reporting', () => {
  it('reports extraction, naming the archive', async () => {
    const seen: DropStatus[] = [];
    await processFiles([zipOf({ 'index.html': '<html>' }, 'my-site.zip')], {
      limits: GENEROUS_LIMITS,
      onStatus: (status) => seen.push(status),
    });

    expect(seen).toEqual([{ title: 'Extracting...', details: 'Extracting my-site.zip...' }]);
  });

  it('says its status before its first wait, so a cancelled run has none left to say', async () => {
    // The hook relies on this: it cannot stop a pipeline that is already
    // running, and it does not filter what a cancelled one reports. A status
    // emitted after a wait would be written over the next selection.
    const seen: DropStatus[] = [];
    const held = heldZip({ 'index.html': '<html>' });
    const running = processFiles([held.zip], {
      limits: GENEROUS_LIMITS,
      onStatus: (status) => seen.push(status),
    });
    expect(seen).toHaveLength(1);

    held.release();
    await running;
    expect(seen).toHaveLength(1);
  });

  it('reports nothing for non-archive input', async () => {
    // Extraction is the only step slow enough to narrate. The hook already shows
    // an opening status before this function is called, so a second
    // near-identical "Processing..." here would only flicker.
    const seen: DropStatus[] = [];
    await processFiles(builtSite(), {
      limits: GENEROUS_LIMITS,
      onStatus: (status) => seen.push(status),
    });

    expect(seen).toEqual([]);
  });

  it('runs without a status reporter', async () => {
    await expect(run(builtSite())).resolves.toMatchObject({ phase: 'ready' });
  });
});

describe('processFiles — failure containment', () => {
  it('never rejects; unexpected failures come back as an error outcome', async () => {
    const exploding = {
      get webkitRelativePath(): string {
        throw new Error('boom');
      },
      name: 'x.html',
    } as unknown as File;

    const outcome = await run([exploding]);

    expect(outcome.phase).toBe('error');
    expect(outcome.status.title).toBe("Couldn't prepare the files");
    expect(outcome.status.details).toBe('boom');
  });

  it('preserves the source name on an error outcome', async () => {
    const outcome = await run([fileAt('dist/app.js', 'x')]);
    expect(outcome.sourceName).toBe('dist');
  });
});
