/** A reply without its Markdown, for places that show plain text: Telegram, one-line previews. A link keeps its words. */
export const unmark = (s: string): string =>
  s
    .replace(/```[^\n`]*\n?/g, '')
    .replace(/!?\[([^\]]*)\]\((?:<[^>]*>|[^)\s]*)\)?/g, (_m, words: string) => words)
    .replace(/^\s{0,3}(?:#{1,6}|>+)\s+/gm, '')
    .replace(/\*\*|~~|`/g, '')
    .trim();
