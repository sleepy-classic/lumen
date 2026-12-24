// Error type shared by all library modules.

export type LibraryErrorCode =
  | 'PLAYLIST_NOT_FOUND'
  | 'PLAYLIST_DELETED'
  | 'PLAYLIST_NOT_DELETED'
  | 'TRACK_NOT_FOUND'
  | 'FOLDER_NOT_FOUND'
  | 'INVALID_NAME'
  | 'INVALID_TRACK'
  | 'INVALID_RULES'
  | 'INVALID_INDEX'
  | 'INVALID_TRACK_LIST'
  | 'INVALID_PLAYLIST_ORDER'
  | 'INVALID_COVER'
  | 'COVER_TOO_LARGE'
  | 'COVER_UNSUPPORTED_TYPE'
  | 'NOT_SMART_PLAYLIST'
  | 'NOT_MANUAL_PLAYLIST'
  | 'NOT_DUPLICATE'
  | 'INVALID_PLAY'
  | 'UNSUPPORTED_FILE'
  | 'INVALID_FILE'
  | 'BIN_EXPIRED';

export class LibraryError extends Error {
  readonly code: LibraryErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: LibraryErrorCode, message?: string, details?: Record<string, unknown>) {
    super(message ?? code);
    this.name = 'LibraryError';
    this.code = code;
    this.details = details;
  }
}

export function isLibraryError(error: unknown, code?: LibraryErrorCode): error is LibraryError {
  return error instanceof LibraryError && (code === undefined || error.code === code);
}
