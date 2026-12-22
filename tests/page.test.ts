import { describe, expect, it } from 'vitest';
import { pageIn, pageInTextFile } from '../src/page';
import { file } from './fixtures/builders';

const PAGE =
  '<!doctype html>\n<html>\n<head><title>Bake sale menu</title></head>\n<body><h1>Menu</h1></body>\n</html>';
const block = (code: string) => `\`\`\`html\n${code}\n\`\`\``;

describe('pageIn', () => {
  it.each([
    ['a page on its own', PAGE],
    ['a page with space around it', `\n\n  ${PAGE}\n\n`],
    ['the code block it came in', block(PAGE)],
    ['a whole answer around it', `Here is your page:\n\n${block(PAGE)}\n\nEnjoy the bake sale!`],
    ['an answer copied without its block marks', `Here is your page:\n\nhtml\n${PAGE}\n\nEnjoy!`],
    ['a code block cut off before it closed', `Here you go:\n\n\`\`\`html\n${PAGE}`],
    ['a page copied on Windows', `Here:\r\n\`\`\`html\r\n${PAGE}\r\n\`\`\`\r\n`],
  ])('finds %s, and nothing but the page', async (_what, text) => {
    const page = pageIn(text);
    expect((await page?.text())?.trim()).toBe(PAGE);
  });

  it('keeps a comment that comes before the page', async () => {
    const text = `<!-- made for the school -->\n${PAGE}`;
    expect(await pageIn(text)?.text()).toBe(text);
  });

  it('takes a page with no doctype when the text or its code block starts with it', async () => {
    const page = '<html><body>Hi</body></html>';
    expect(await pageIn(page)?.text()).toBe(page);
    expect(await pageIn(`Here:\n${block(page)}`)?.text()).toBe(page);
  });

  it('takes a page that never closes, as a browser does', async () => {
    expect(await pageIn('<!doctype html><h1>Hi</h1>')?.text()).toBe('<!doctype html><h1>Hi</h1>');
  });

  it('takes the first of several', async () => {
    const second = PAGE.replace('Menu</h1>', 'About</h1>');
    const page = pageIn(`One:\n${block(PAGE)}\nTwo:\n${block(second)}`);
    expect((await page?.text())?.trim()).toBe(PAGE);
  });

  it.each([
    ['words', 'see you at 5'],
    ['nothing', ''],
    ['a file name, which is the text beside a copied file', 'menu.html'],
    ['words about a page', 'Start every page with <!doctype html> and <html>.'],
    ['a piece of a page', '<style>p{}</style><div><h1>Hi</h1></div>'],
    ['styles in a code block', '```css\np { color: red }\n```'],
    [
      'an app that draws its own <html>',
      'export default function Layout({ children }) {\n  return (\n    <html lang="en">\n      <body>{children}</body>\n    </html>\n  );\n}',
    ],
  ])('finds no page in %s', (_what, text) => {
    expect(pageIn(text)).toBeNull();
  });

  it('is named by its title, read as a browser reads it, and published as index.html', () => {
    const page = pageIn('<!doctype html><title>\n  Tom &amp; Jerry / 2026 </title>');
    expect(page?.name).toBe('Tom & Jerry / 2026');
    expect(page?.webkitRelativePath).toBe('index.html');
    expect(page?.type).toBe('text/html');
  });

  it('keeps the name its text came under', () => {
    expect(pageIn(PAGE, 'menu.txt')?.name).toBe('menu.txt');
  });

  it('is named index.html when it has no title', () => {
    expect(pageIn('<!doctype html><h1>Hi</h1>')?.name).toBe('index.html');
  });
});

describe('pageInTextFile', () => {
  it.each(['menu.txt', 'index.html.txt', 'MENU.TXT'])('finds the page in %s', async (name) => {
    const page = await pageInTextFile(file(name, PAGE));
    expect(page?.name).toBe(name);
    expect(page?.webkitRelativePath).toBe('index.html');
    expect(await page?.text()).toBe(PAGE);
  });

  it('finds none in a text file of words, nor in a file that is not text', async () => {
    expect(await pageInTextFile(file('notes.txt', 'see you at 5'))).toBeNull();
    expect(await pageInTextFile(file('notes.md', PAGE))).toBeNull();
  });

  it('names a file it cannot read', async () => {
    const gone = file('menu.txt', PAGE);
    gone.text = () => Promise.reject(new DOMException('gone', 'NotReadableError'));
    await expect(pageInTextFile(gone)).rejects.toThrow('menu.txt');
  });
});
