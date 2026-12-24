// Browser-only helpers for file pickers and downloads. The shell calls these from a click handler.
// Not used by the storage modules and not covered by the Node tests.

/** Saves text as a file download. `download` is the suggested file name. */
export function downloadTextFile(fileName: string, text: string, mime: string = 'application/json'): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface PickFilesOptions {
  /** Value for the file input accept attribute, for example "audio/*" or ".m3u,.json,audio/x-mpegurl". */
  accept: string;
  multiple?: boolean;
}

/**
 * Opens the browser file picker. Call it directly from a click or key handler so the
 * browser allows the picker. Resolves with an empty list when the user cancels.
 */
export function pickFiles(options: PickFilesOptions): Promise<File[]> {
  return new Promise<File[]>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = options.accept;
    input.multiple = options.multiple === true;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.setAttribute('aria-hidden', 'true');

    let settled = false;
    const finish = (files: File[]): void => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };

    input.addEventListener('change', () => {
      finish(input.files ? Array.from(input.files) : []);
    });
    input.addEventListener('cancel', () => finish([]));
    document.body.appendChild(input);
    input.click();
  });
}
