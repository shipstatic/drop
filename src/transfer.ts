/**
 * What a drop or a paste carries: `DataTransfer` in, files out.
 *
 * A browser hands both over as the same object, so they are read by the same
 * code, and whatever can be dropped can be pasted.
 */
import { traverseFileTree, UNREADABLE_FILES } from './entries';
import { setRelativePath } from './files';
import { pageIn } from './page';

/**
 * How a selection's files arrive: at once, or after its folders are read. Each
 * call reads them again, which is what lets a selection be retried.
 */
export type Collect = () => Promise<File[]>;

/**
 * The files and folders in a transfer, or null when it carries none.
 *
 * The transfer is valid only synchronously, since the browser empties it at the
 * first await: every item is captured here, and the folders are read by the
 * `Collect` this returns.
 */
export function filesIn(transfer: DataTransfer): Collect | null {
  const loose: File[] = [];
  const folders: FileSystemEntry[] = [];
  let unreadable = false;

  for (const item of Array.from(transfer.items)) {
    if (item.kind !== 'file') continue;
    let entry: FileSystemEntry | null | undefined;
    try {
      entry = item.webkitGetAsEntry?.();
    } catch {
      // The file itself, below, is the fallback.
    }
    if (entry?.isDirectory) {
      folders.push(entry);
      continue;
    }
    const file = item.getAsFile();
    if (file) {
      // Root files carry their own name as path, matching traverseFileTree
      setRelativePath(file, file.name);
      loose.push(file);
    } else {
      unreadable = true;
    }
  }

  if (folders.length === 0 && loose.length === 0 && !unreadable) return null;

  // Read whole or refused: an item that gave neither a folder nor a file fails
  // the selection rather than leaving its siblings to deploy without it.
  return async () => {
    if (unreadable) throw new Error(UNREADABLE_FILES);
    const files = [...loose];
    await Promise.all(folders.map((folder) => traverseFileTree(folder, files, folder.name)));
    return files;
  };
}

/**
 * What a paste holds to publish: its files, or the page in its text. Null when
 * it holds neither.
 */
export function pasteIn(source: DataTransfer | string): Collect | null {
  if (typeof source !== 'string') return filesIn(source) ?? pasteIn(source.getData('text/plain'));
  const page = pageIn(source);
  return page && (async () => [page]);
}
