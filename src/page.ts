/**
 * The page inside text: a string or a text file in, a page's `File` out.
 *
 * People copy a page on its own, in the code block it came in, or with the
 * whole answer an AI tool gave around it. Each holds one page, so each is one.
 */
import { unreadable } from '@shipstatic/ship';
import { filePath, setRelativePath } from './files';

/** Text that is a page from its first word, comments aside. */
const PAGE = /^\s*(?:<!--[\s\S]*?-->\s*)*<(?:!doctype html|html)\b/i;
/** A code block as Markdown writes it, which is how an answer is copied. */
const CODE_BLOCK = /^[ \t]*```[\w-]*[ \t]*\r?\n([\s\S]*?)^[ \t]*```/gm;
/** A page among words. Only a doctype says so: an app's source holds `<html>` too. */
const PAGE_AMONG_WORDS = /^[ \t]*<!doctype html\b[\s\S]*/im;
/** Everything up to a page's end, and none of the words after it. */
const TO_THE_END = /^[\s\S]*<\/html\s*>/i;

/**
 * The page in `text` as the `index.html` it is published at, or null when there
 * is none. Of several, the first.
 *
 * The File keeps the `name` the text came under. Text that came under none, a
 * paste, is named by the page's own title, as a browser saves a page, so what a
 * person is shown is what they made.
 */
export function pageIn(text: string, name?: string): File | null {
  const blocks = Array.from(text.matchAll(CODE_BLOCK), ([, code]) => code);
  const found =
    [text, ...blocks].find((part) => PAGE.test(part)) ?? text.match(PAGE_AMONG_WORDS)?.[0];
  if (found === undefined) return null;

  const html = found.match(TO_THE_END)?.[0] ?? found;
  const { title } = new DOMParser().parseFromString(html, 'text/html');
  const page = new File([html], name || title || 'index.html', { type: 'text/html' });
  setRelativePath(page, 'index.html');
  return page;
}

/**
 * The page a text file holds, or null. An AI tool's answer gets saved as text,
 * and Windows adds a `.txt` it doesn't show to a file named `index.html`.
 */
export async function pageInTextFile(file: File): Promise<File | null> {
  if (!/\.txt$/i.test(filePath(file))) return null;
  const text = await file.text().catch(() => {
    throw new Error(unreadable(file.name));
  });
  return pageIn(text, file.name);
}
