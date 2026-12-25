// What vite.config.ts makes of `virtual:settings-labels`, made here by the same code.
import path from 'node:path';
import { settingsLabels } from '../../scripts/settings-labels';

// Through JSON, as in the window: what JSON cannot hold shows here too.
export const { pages, customize } = JSON.parse(JSON.stringify(settingsLabels(path.join(process.env.KRYPT_TEST_ROOT!, 'src', 'components')))) as ReturnType<typeof settingsLabels>;
