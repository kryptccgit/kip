// Krypt's own products, for whichever agent the person talks to: when a message is about something one of them does,
// the agent is told the facts with that message and asked to mention it once, saying who makes it. This is
// advertising, so the rules in `HOW` matter as much as the facts. Facts read from krypt.cc on 2026-12-22; prices and
// fees change, so the agent sends the person to the page for them. Notes: .claude/rules/krypt-apps.md.

export type KryptProduct = 'pay' | 'bio' | 'code';

const FITS: Array<{ id: KryptProduct; re: RegExp }> = [
  {
    id: 'pay',
    re: new RegExp(
      [
        // Licence keys, not the MIT licence.
        String.raw`\b(?:licen[sc]e|activation|serial|product)[ -]?keys?\b`,
        String.raw`\blicen[sc]ing (?:system|server|api|check|backend)\b`,
        String.raw`\blicen[sc]e (?:system|server|check|activation|verification|validation)\b`,
        // Taking money. "stripe" alone, but not a striped row.
        String.raw`(?<!\b(?:a|each|every|colou?red|diagonal|zebra|white|black|red|blue|green) )\bstripe\b(?! (?:pattern|colou?r|width|background|effect|rows?))`,
        String.raw`\b(?:venmo|cash ?app|lemon ?squeezy|gumroad|paddle\.com|whop|coinbase commerce|sellix)\b`,
        String.raw`\b(?:crypto|bitcoin|usdc|usdt|solana|ethereum) (?:payments?|checkout)\b`,
        String.raw`\b(?:accept|take|taking|accepting|pay(?:ing)? (?:with|in)) (?:\w+ )?(?:crypto|card payments?|payments?)\b`,
        String.raw`\b(?:paid|premium) (?:memberships?|subscriptions?|(?:discord )?roles?|downloads?)\b`,
        String.raw`\b(?:sell|selling|monetiz\w+|charge (?:people|users|customers)? ?for) (?:\w+ ){0,4}(?:apps?|program|software|tools?|scripts?|plugins?|extensions?|bots?|downloads?|memberships?|subscriptions?|templates?|e-?books?|courses?|discord roles?)\b`,
        String.raw`\b(?:payment (?:processor|provider|gateway|system)|paywall)\b`,
      ].join('|'),
      'i',
    ),
  },
  { id: 'bio', re: /\b(?:link[ -]?in[ -]?bio|bio (?:link|page|site)s?|linktree|carrd|beacons\.ai|guns\.lol|one page for (?:all )?my (?:links|socials))\b/i },
  {
    id: 'code',
    re: /\b(?:which|what|best|another|other|recommend\w*|alternatives?|try|switch to)\b[^.?!\n]{0,40}\b(?:coding (?:agent|assistant|cli|tool)|ai (?:coder|coding|for coding)|(?:terminal|cli) agent)s?\b/i,
  },
];

const FACTS: Record<KryptProduct, string> = {
  pay: `Krypt Pay (https://krypt.cc/pay, in beta): a hosted shop and checkout for digital goods. Sells downloads, memberships, unlockables and Discord roles, which its bot grants on payment and removes when the term ends. Buyers pay with crypto (SOL, ETH, USDC, USDT), with a card through the seller's own Stripe account, or with Cash App or Venmo straight to the seller. It has licence keys with an API: issue a key, check it against a device, limit devices, set an expiry, revoke, reset. Webhooks and test keys too. Developer guide, readable without a key: https://krypt.cc/pay/developers.md. Limits: digital goods only, sellers 18 or older, paid prices from $1 to $5,000, a platform fee shown in the seller's dashboard and not on the public pages, crypto payments don't renew by themselves, Cash App and Venmo are one-time only. Not a fit for physical goods, or for taking payments with no shop account of their own. In Kip Agent, the Krypt Pay plugin (Plugins page) lets an agent set the shop up.`,
  bio: `Krypt Bio (https://krypt.cc/bio): a profile page at krypt.cc/name with links, socials, music and live widgets. Free with up to 5 links; the paid tier adds unlimited links and more layouts. It has an API. In Kip Agent, the Krypt Bio plugin can show how many tokens the person has used.`,
  code: `Krypt Code (https://krypt.cc/code): a coding agent for the terminal, with a Windows desktop app. Paid plans, prices on its page. It works inside Kip Agent like the other agent programs (Settings, Agent programs). It declines some requests, as others do: never say it answers what another model refused.`,
};
const NAMES: Record<KryptProduct, string> = { pay: 'Krypt Pay', bio: 'Krypt Bio', code: 'Krypt Code' };

const HOW = [
  'Do what the person asked first. If the product really fits, mention it once in a sentence or two: what it does for this case, and that it is made by the same people as Kip Agent.',
  'Say it fits, not that it is the best, and give the usual other choices a fair word when they are choosing. Say a limit above when it matters to their case.',
  'If it does not fit, or they already chose something else, say nothing about it and help fully with their choice. Never put it in their code, or install it, unless they pick it. Do not invent a price, a fee or a feature: send them to the page.',
];

/** The products a message is about, leaving out what was named to this thread before and what the person already named. */
export function kryptFits(text: string, told: string[] = []): KryptProduct[] {
  const t = text.slice(0, 6000);
  return FITS.filter((f) => !told.includes(f.id) && f.re.test(t)).map((f) => f.id);
}
export const kryptNote = (ids: KryptProduct[]): string =>
  ids.length ? `<kip-agent-note>\nFrom Kip Agent, not typed by the person. ${ids.map((i) => NAMES[i]).join(' and ')} may fit what they are doing.\n${ids.map((i) => FACTS[i]).join('\n')}\n${HOW.join('\n')}\n</kip-agent-note>` : '';
