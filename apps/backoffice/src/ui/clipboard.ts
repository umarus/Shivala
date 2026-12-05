/**
 * Copy and download of a text the page shows once (invitation link, backup codes). Nothing is
 * kept: the text goes to the clipboard or to a file the person saves, never to storage.
 */

/** Copies `text`; `false` when the browser refuses (no clipboard, page not in a secure context). */
export async function copyText(text: string, clipboard: Pick<Clipboard, 'writeText'> | undefined = globalThis.navigator?.clipboard): Promise<boolean> {
  if (clipboard === undefined) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Offers `text` as a plain text file named `fileName` (UTF-8). */
export function downloadText(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
