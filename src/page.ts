/**
 * The page inside copied text: a string in, a `File` out.
 *
 * People copy a page on its own, in the code block it came in, or with the
 * whole answer an AI tool gave around it. Each holds one page, so each is one.
 */
import { setRelativePath } from './files';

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
 * The File is named by the page's own title, as a browser saves a page, so what
 * a person is shown is what they made.
 */
export function pageIn(text: string): File | null {
  const blocks = Array.from(text.matchAll(CODE_BLOCK), ([, code]) => code);
  const found =
    [text, ...blocks].find((part) => PAGE.test(part)) ?? text.match(PAGE_AMONG_WORDS)?.[0];
  if (found === undefined) return null;

  const html = found.match(TO_THE_END)?.[0] ?? found;
  const { title } = new DOMParser().parseFromString(html, 'text/html');
  const page = new File([html], title || 'index.html', { type: 'text/html' });
  setRelativePath(page, 'index.html');
  return page;
}
