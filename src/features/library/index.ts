// Public entry point for the library and playlists area.

export * from './types.ts';
export * from './errors.ts';
export * from './i18n.ts';
export * from './normalize.ts';
export * from './dates.ts';
export * from './covers.ts';
export * from './smart.ts';
export * from './sortFilter.ts';
export * from './duplicates.ts';
export * from './insights.ts';
export * from './playlistFiles.ts';
export * from './library.ts';
export * from './browser.ts';

export { MemoryBackend, createIndexedDbBackend } from './backend.ts';
export type { LibraryBackend } from './backend.ts';
export {
  IndexedDbBackend,
  openLibraryDatabase,
  deleteLibraryDatabase,
  LIBRARY_DB_NAME,
  LIBRARY_DB_VERSION,
  COLLECTION_NAMES,
  STORE_NAMES,
  META_STORE,
  BLOB_STORE,
} from './idb.ts';
export type { IndexedDbBackendOptions } from './idb.ts';
