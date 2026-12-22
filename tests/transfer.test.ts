import { describe, expect, it } from 'vitest';
import { filesIn, pasteIn } from '../src/transfer';
import { clipboard, dataTransferItem, entryTree, file } from './fixtures/builders';

const PAGE = '<!doctype html><title>Menu</title>';
const item = (name: string) => dataTransferItem({ asFile: file(name) });
const paths = (files: File[] | undefined) => files?.map((f) => f.webkitRelativePath).sort();

describe('filesIn', () => {
  it('reads files and folders together, each under its own path', async () => {
    const [folder] = entryTree({ site: { 'index.html': '<html>', css: { 'a.css': 'p{}' } } });
    const collect = filesIn(
      clipboard({ items: [dataTransferItem({ entry: folder }), item('b.png')] }),
    );
    expect(paths(await collect?.())).toEqual(['b.png', 'site/css/a.css', 'site/index.html']);
  });

  it('captures every item before anything is awaited', async () => {
    const items = [item('a.html'), item('b.css')];
    const collect = filesIn(clipboard({ items }));
    items.length = 0; // what the browser does at the first await
    expect(paths(await collect?.())).toEqual(['a.html', 'b.css']);
  });

  it('reads the same selection again when asked again', async () => {
    const [folder] = entryTree({ site: { 'index.html': '<html>' } });
    const collect = filesIn(
      clipboard({ items: [dataTransferItem({ entry: folder }), item('b.png')] }),
    );
    await collect?.();
    expect(paths(await collect?.())).toEqual(['b.png', 'site/index.html']);
  });

  it('is null for a transfer that carries no file', () => {
    expect(filesIn(clipboard({ items: [dataTransferItem({ kind: 'string' })] }))).toBeNull();
  });
});

describe('pasteIn', () => {
  it('takes the files over the text beside them', async () => {
    const collect = pasteIn(clipboard({ items: [item('menu.html')], text: PAGE }));
    expect((await collect?.())?.map((f) => f.name)).toEqual(['menu.html']);
  });

  it.each([
    ['the text of a paste', clipboard({ text: PAGE })],
    ['text by itself', PAGE],
  ])('takes the page in %s', async (_what, source) => {
    expect((await pasteIn(source)?.())?.map((f) => f.name)).toEqual(['Menu']);
  });

  it('is null when there is neither', () => {
    expect(pasteIn(clipboard({ text: 'see you at 5' }))).toBeNull();
    expect(pasteIn(clipboard())).toBeNull();
    expect(pasteIn('')).toBeNull();
  });
});
