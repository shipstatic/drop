# @shipstatic/drop

Headless file processing for ShipStatic deployments.

A React hook that prepares files for deployment with [@shipstatic/ship](https://www.npmjs.com/package/@shipstatic/ship): drag & drop with folder support, ZIP extraction, path normalization, and validation against your account's real platform limits. No UI, full styling control.

## Installation

```bash
npm install @shipstatic/drop @shipstatic/ship
```

React 18 or 19 is a peer dependency.

## Quick start

```tsx
import { useDrop } from '@shipstatic/drop';
import Ship from '@shipstatic/ship';

const ship = new Ship({ token: 'deploy-your-token' });

function Uploader() {
  const drop = useDrop({ ship });

  const upload = async () => {
    await ship.deployments.upload(drop.getFilesForUpload());
  };

  return (
    <div>
      <div
        {...drop.getDropzoneProps()}
        style={{
          border: '2px dashed',
          borderColor: drop.isDragging ? 'blue' : 'gray',
          padding: 40,
          textAlign: 'center',
        }}
      >
        <input {...drop.getInputProps()} />
        {drop.isDragging ? 'Drop here' : 'Click or drag a folder'}
      </div>

      {drop.status && (
        <p>
          {drop.status.title}: {drop.status.details}
        </p>
      )}

      <button onClick={upload} disabled={drop.validFiles.length === 0}>
        Deploy {drop.validFiles.length} files
      </button>
    </div>
  );
}
```

## Why it exists

Ship's SDK deploys files. It doesn't do the browser-side work of *getting* them:

- **Folder drag & drop** via `webkitGetAsEntry`, traversed to exhaustion (`readEntries` returns at most 100 entries per call, so a naive reader truncates large folders)
- **ZIP extraction**, off the main thread
- **Path normalization** — the common directory prefix is stripped so `my-site/index.html` deploys as `index.html`
- **A home page** — a site's only page is published as `index.html`, whatever its file is called
- **A page saved as text** — one `.txt` file that holds an HTML page is published as that page
- **Validation** against your live limits from `ship.getLimits()`, using Ship's own validator so client and server can never disagree
- **React state** for the whole lifecycle

## `useDrop(options)`

```ts
const drop = useDrop({ ship });
```

| Option | Type | Purpose |
|--------|------|---------|
| `ship` | `Pick<Ship, 'getLimits'>` | Your Ship client — used for platform limits. A real `Ship` satisfies it. |

### What it returns

```ts
interface DropReturn {
  // State
  phase: 'idle' | 'processing' | 'ready' | 'error';
  isProcessing: boolean;   // phase === 'processing'
  isDragging: boolean;     // pointer is over the dropzone
  isInteractive: boolean;  // idle or ready
  hasError: boolean;       // phase === 'error'
  files: ProcessedFile[];
  validFiles: ProcessedFile[];  // only those that passed validation
  sourceName: string;      // ZIP, folder or file name, or a pasted page's title; '' for several loose files
  status: DropStatus | null;
  needsBuild: boolean;
  canRetry: boolean;       // the platform couldn't be asked; the files are fine

  // Prop getters
  getDropzoneProps: (options?: { clickable?: boolean }) => { ... };
  getInputProps: (mode?: PickerMode) => { ... };  // 'folder' (default) | 'files'

  // Actions
  open: (mode?: PickerMode) => void;             // trigger a picker (default: folder)
  paste: (source: ClipboardEvent | string) => boolean; // see "Pasting"
  processFiles: (files: File[]) => Promise<void>; // advanced — see below
  retry: () => void;                             // run the same selection again
  reset: () => void;

  getFilesForUpload: () => File[];  // raw Files for ship.deployments.upload()
}
```

**`isDragging` is not a phase.** It's a pointer state that can occur over any phase, so a ready set stays ready while a new folder is dragged over it. Switch on `phase`; style on `isDragging`.

### Phases

```
idle → processing → ready   (deployable)
                  → error   (see status)
```

`status` carries what to show the user:

```ts
interface DropStatus {
  title: string;
  details: string;
  errors?: string[];    // per-file breakdown, on multi-error failures
  warnings?: string[];  // non-blocking, e.g. excluded empty files
}
```

To react to a phase change, use the state — that's what it's for:

```tsx
useEffect(() => {
  if (drop.phase === 'ready') track('files_ready', drop.files.length);
}, [drop.phase]);
```

## Prop getters

```tsx
<div {...drop.getDropzoneProps()}>
  <input {...drop.getInputProps()} />
</div>
```

Drag-only, with your own triggers:

```tsx
<div {...drop.getDropzoneProps({ clickable: false })}>
  <input {...drop.getInputProps('folder')} />
  <input {...drop.getInputProps('files')} />
  <button onClick={() => drop.open('folder')}>Select folder</button>
  <button onClick={() => drop.open('files')}>Select files</button>
</div>
```

`getDropzoneProps()` handles `webkitGetAsEntry` internally, which is what preserves folder structure. Calling `processFiles()` yourself loses it — the browser invalidates `dataTransfer.items` at the first `await`, so entries must be captured synchronously.

### Two pickers

`PickerMode` is `'folder' | 'files'`, and **folder is the default** — a bare `getInputProps()` / `open()`, and the dropzone's own click, open the folder picker.

An `<input>` is either a folder picker or a file picker, so each mode owns its own element and its own ref: a UI offering both renders **both inputs**, and `open(mode)` clicks whichever is mounted. Exactly one attribute differs — `webkitdirectory` in folder mode, `accept` in files mode.

Wrap `open` in a handler rather than passing it by reference (`onClick={() => drop.open('files')}`): React hands a click handler a `MouseEvent`, which would otherwise arrive as the mode.

### Pasting

`paste` takes what was copied: files, folders and ZIPs as a drop would, or a page's HTML, which becomes the `index.html`. An AI tool's whole answer works too: the page inside it is found, and the words around it are left out.

```tsx
useEffect(() => {
  const onPaste = (event: ClipboardEvent) => void drop.paste(event);
  document.addEventListener('paste', onPaste);
  return () => document.removeEventListener('paste', onPaste);
}, [drop.paste]);
```

It answers whether there was something to publish. A paste with nothing in it is left alone, and so is one into an input, a textarea or editable text. Drop adds no listener of its own, because only your page knows when it is ready for one.

A button passes the text itself, and can say so when there is no page in it. Browsers give a button only text, so copied files need the keyboard:

```tsx
const found = drop.paste(await navigator.clipboard.readText());
if (!found) setMessage("That isn't a page. Copy all of its HTML and try again.");
```

**Selecting and pasting are not second code paths.** A picked or pasted file set runs the identical pipeline as a dropped one, with the same paths, the same source name and the same verdict. The `accept` list is a *hint* that biases what the file dialog shows first; it decides nothing, since every dialog offers an all-files escape and drag & drop ignores `accept` outright. What files may be deployed is one rule, applied downstream of every entry point.

## Validation

Validation is **atomic**: if any file fails, every non-excluded file is marked `validation_failed` and nothing is deployable. Call `reset()` and start over.

When `canRetry` is true, the files weren't the problem: the platform couldn't be reached to ask what it accepts. `retry()` runs the same selection again, so nobody has to choose their files twice.

Empty files (0 bytes) are `excluded` with a warning rather than failing the deploy.

| Status | Meaning |
|--------|---------|
| `pending` | Awaiting validation |
| `processing_error` | Failed during processing |
| `excluded` | Excluded with a warning — not an error |
| `validation_failed` | Failed validation; blocks deployment |
| `ready` | Deployable |

These are Ship's own values. Drop adds none of its own, so a `ProcessedFile` is directly expressible as Ship's `ValidatableFile` — and you compare against `FileValidationStatus`, imported from `@shipstatic/ship`, rather than a drop-specific alias:

```ts
import { FileValidationStatus } from '@shipstatic/ship';

const ready = drop.files.filter(f => f.status === FileValidationStatus.READY);
```

## A project that isn't built

Drop recognises an unbuilt project (source files with `package.json` / `node_modules`) and sets `needsBuild`. `node_modules` stays behind (it is skipped during traversal and stripped from folder-picker selections), and so does whatever the project's `.gitignore` lists, read the way git reads it, so an old `dist/` the project ignores never rides along. A project's source isn't the site, so the deploy rules, the `index.html` at the top among them, don't apply to it: Astro, Next.js, SvelteKit and Eleventy have no `index.html` until they are built, and the rules judge what the build makes. Every file goes straight to `ready`, and the build gives the verdict.

ShipStatic's API publishes the files you send and doesn't build them, so check the signal before you deploy, and ask for the built folder instead:

```tsx
if (drop.needsBuild) {
  showMessage("This project isn't built yet. Build it, then drop the folder the build makes, like dist.");
} else {
  await ship.deployments.upload(drop.getFilesForUpload());
}
```

ShipStatic's own apps send a project to be built. That isn't part of the public API.

## ZIP handling

A **single** dropped ZIP is extracted and its contents deployed. ZIPs among several files are treated as ordinary files. Archive paths are sanitized against directory traversal (`../../config.json` → `config.json`). A ZIP that can't be read or opened is an error that names it.

## Without React

The pipeline is a plain function, so any UI layer can use it:

```ts
import { processFiles } from '@shipstatic/drop';
import { FileValidationStatus } from '@shipstatic/ship';

const outcome = await processFiles(files, { limits: await ship.getLimits() });

if (outcome.phase === 'error') {
  console.error(outcome.status.title, outcome.status.details);
} else if (outcome.needsBuild) {
  console.error("This project isn't built yet. Build it, then drop the folder the build makes.");
} else {
  const ready = outcome.files.filter(f => f.status === FileValidationStatus.READY);
  await ship.deployments.upload(ready.map(f => f.file));
}
```

It never throws: a missing entry point, an oversized file, and an unexpected failure all come back as an `error` outcome. Pass `onStatus` to report progress during extraction.

## Testing your components

`@shipstatic/drop/testing` builds the fixtures so your tests don't have to:

```tsx
import { createMockDrop, createMockProcessedFile } from '@shipstatic/drop/testing';

it('renders the file count', () => {
  const drop = createMockDrop({
    phase: 'ready',
    files: [createMockProcessedFile('index.html')],
  });

  render(<Dropzone drop={drop} />);
  expect(screen.getByText('1 file')).toBeInTheDocument();
});
```

Override any field — including with your own spies, which is how you assert on interactions:

```tsx
const reset = vi.fn();
const drop = createMockDrop({ phase: 'ready', reset });

render(<Dropzone drop={drop} />);
await userEvent.click(screen.getByText('Clear'));

expect(reset).toHaveBeenCalled();
```

The subpath deliberately ships no spy or matcher helpers of its own — your test framework already has better ones.

| Export | Purpose |
|--------|---------|
| `createMockDrop(overrides?)` | A complete `DropReturn`; convenience booleans and `validFiles` derive from `phase` and `files` unless overridden |
| `createMockProcessedFile(name, options?)` | A `ProcessedFile` backed by a real `File` |
| `createMockFileWithPath(name, path, content?, type?)` | A real `File` carrying a folder-relative path |
| `mockUseDrop(overrides?)` | A `useDrop` replacement, for components that call the hook themselves |

If your component **receives** `drop` as a prop, you need nothing else — pass it a
`createMockDrop()`. If it calls `useDrop` internally, replace the module:

```tsx
import { mockUseDrop } from '@shipstatic/drop/testing';

vi.mock('@shipstatic/drop', () => ({ useDrop: mockUseDrop({ phase: 'ready' }) }));
```

A few habits keep these tests honest:

- **Mock at the boundary.** Mock `DropReturn`, not drop's internals.
- **Test states, not implementation.** Assert on phases and what the UI shows.
- **Use your own spies.** Pass `vi.fn()` through `createMockDrop` overrides.
- **Dragging is a flag.** `createMockDrop({ isDragging: true })` works with any `phase`.
- **Build statuses inline.** A `DropStatus` is `{ title, details }`; there are no status factories to drift from the real copy.

## Gotchas

- **`webkitRelativePath` is the handoff.** Drop writes each file's deploy path there, and the ShipStatic SDK reads it. Don't modify it in between.
- **`stripCommonPrefix` mutates File objects.** It returns new `ProcessedFile`s but rewrites `webkitRelativePath` on the underlying `File` — deliberately, because that's what the SDK reads.
- **A drop read only in part is refused.** If any file, folder or dropped item cannot be read, the drop ends in the `error` phase under "Couldn't prepare the files", naming what could not be read. Nothing is deployed without it.
- **No MD5 here.** Ship computes each file's MD5 for its manifest.
- **`type` is the browser's report.** The platform derives `Content-Type` server-side from the path, so drop bundles no MIME database.

## Also available

Part of [ShipStatic](https://shipstatic.com). This package is a building
block; the ways to actually deploy something are listed at
[shipstatic.com](https://shipstatic.com).

## License

MIT
