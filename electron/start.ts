// What Electron runs: main.js, through a door that costs less than running it directly.
// Electron loads the file package.json names as a possible module, which reads and keeps the 1.5 MB of main.js twice.
// A plain require reads it once, and only a file that is required can use the compile cache: node keeps the compiled
// form in the data folder and the next start skips the work.
// The cache is for Windows alone. There the app's own files sit in a folder the person can write to anyway; on a Mac they
// do not, and compiled code read from the data folder would be a way around the app's signature.
import './datadir';
import { enableCompileCache } from 'node:module';
import path from 'node:path';
import { app } from 'electron';

if (process.platform === 'win32') enableCompileCache(path.join(app.getPath('userData'), 'compile-cache'));
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('./main.js');
