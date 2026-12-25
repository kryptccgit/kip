// Made at build time (scripts/settings-labels.ts): each settings page's labels, with the words under them, by file name.
declare module 'virtual:settings-labels' {
  export const pages: Record<string, Array<[label: string, more: string]>>;
  export const customize: Record<string, Array<[label: string, more: string]>>;
}
