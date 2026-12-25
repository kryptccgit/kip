import type { z as Zod } from 'zod';

// What `import { z } from 'zod'` gives in the main process (the alias in vite.config.ts): zod itself is loaded the first
// time a tool list is made, not when the app starts. It is about 100 files, and a start that sits in the tray needs
// none of them. It only works while no module builds a schema as it loads: make those inside a function.

let real: typeof Zod | undefined;
export const z = new Proxy({} as typeof Zod, {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  get: (_none, name) => Reflect.get((real ??= (require('zod') as typeof import('zod')).z), name),
});
