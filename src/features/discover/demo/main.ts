/**
 * Standalone demo entry. The core shell does not need this file:
 * it calls mountDiscover(root, options) itself (see docs/discover.md).
 */
import { mountDiscover } from '../ui.ts';

const root = document.getElementById('app');
if (root) {
  const handle = mountDiscover(root, {});
  (window as unknown as { __lumenDiscover?: unknown }).__lumenDiscover = handle;
}
