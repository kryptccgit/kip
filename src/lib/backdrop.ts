/** Where the window shows a picture or video kept by electron/backdrops.ts. */
export const backdropUrl = (file: string): string => `krypt-att://backdrops/${encodeURIComponent(file)}`;
export const isVideo = (file: string): boolean => /\.(mp4|webm)$/.test(file);
