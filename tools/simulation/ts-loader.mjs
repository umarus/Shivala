// Lets Node run the TypeScript sources of the monorepo directly (no build step, no extra
// dependency): Node strips the types natively; this hook only maps the ".js" specifiers required
// by docs/CONVENTIONS.md §3 to the ".ts" file that actually exists on disk.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const isRelative = specifier.startsWith('./') || specifier.startsWith('../');
      if (isRelative && specifier.endsWith('.js') && error?.code === 'ERR_MODULE_NOT_FOUND') {
        return nextResolve(`${specifier.slice(0, -3)}.ts`, context);
      }
      throw error;
    }
  },
});
