import { describe, expect, it } from 'vitest';
import { filesIn, pasteIn } from '../src/transfer';

/**
 * CAPABILITY TIER, real Chromium (`pnpm test:browser`): a real `DataTransfer`,
 * the object a drop and a paste both hand over. Directory entries stay with the
 * fake, for the reason `files.test.ts` gives.
 */
describe('a real DataTransfer', () => {
  it('gives its files, over the text beside them', async () => {
    const data = new DataTransfer();
    data.setData('text/plain', '<!doctype html><title>Menu</title>');
    data.items.add(new File(['<h1>Hi</h1>'], 'menu.html', { type: 'text/html' }));

    const files = await pasteIn(data)?.();
    expect(files?.map((f) => f.name)).toEqual(['menu.html']);
    await expect(files?.[0].text()).resolves.toBe('<h1>Hi</h1>');
  });

  it('gives the page in its text when it has no files', async () => {
    const data = new DataTransfer();
    data.setData('text/plain', 'Here it is:\n<!doctype html><title>Menu</title></html>\nEnjoy!');

    expect(filesIn(data)).toBeNull();
    const [page] = (await pasteIn(data)?.()) ?? [];
    expect(page.name).toBe('Menu');
    await expect(page.text()).resolves.toBe('<!doctype html><title>Menu</title></html>');
  });
});
