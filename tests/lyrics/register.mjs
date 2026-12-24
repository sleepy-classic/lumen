/* Lets Node run the extensionless TypeScript imports used by the project.
   Usage: node --import ./tests/lyrics/register.mjs --test tests/lyrics/*.test.ts */
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && !/\.[a-zA-Z0-9]+$/.test(specifier) && context.parentURL?.startsWith('file:')) {
      for (const ext of ['.ts', '.mjs', '.js']) {
        const url = new URL(specifier + ext, context.parentURL);
        if (existsSync(fileURLToPath(url))) return nextResolve(specifier + ext, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
