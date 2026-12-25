import colors from 'tailwindcss/colors';
import plugin from 'tailwindcss/plugin';

// The hues that say something (a warning, a failure, a price) go by variables too, so a light page can use darker ones:
// each shade steps to one that reads on paper, and the solid fills in the middle stay.
const HUES = ['amber', 'rose', 'emerald', 'sky', 'violet', 'indigo', 'cyan', 'red', 'green', 'yellow', 'orange', 'blue', 'pink', 'purple', 'fuchsia', 'teal', 'lime'];
const ON_PAPER = { 50: 900, 100: 900, 200: 800, 300: 700, 400: 600, 900: 200, 950: 100 };
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
const hues = Object.fromEntries(HUES.map((h) => [h, Object.fromEntries(SHADES.map((s) => [s, ON_PAPER[s] ? `rgb(var(--c-${h}-${s}, ${rgb(colors[h][s])}) / <alpha-value>)` : colors[h][s]]))]));
const light = Object.fromEntries(HUES.flatMap((h) => Object.entries(ON_PAPER).map(([s, to]) => [`--c-${h}-${s}`, rgb(colors[h][to])])));

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ...hues,
        // Krypt brand tokens — see KRYPT-BRANDING.md §2. The accent and the void follow the person's look
        // (Settings, Appearance; src/lib/look.ts): CSS variables, defaulting to the brand's own values.
        'krypt-black': '#000000',
        'krypt-void': 'var(--k-void)',
        'krypt-surface': 'rgb(var(--k-surface) / <alpha-value>)',
        'krypt-panel': 'rgb(var(--k-panel) / <alpha-value>)',
        'krypt-muted': 'rgb(var(--k-muted) / <alpha-value>)',
        // White is the colour of text and lines, the person's to pick. `pure` is white whatever they picked.
        white: 'rgb(var(--k-ink) / <alpha-value>)',
        pure: '#FFFFFF',
        'krypt-indigo': 'rgb(var(--k-a1) / <alpha-value>)',
        'krypt-purple': 'rgb(var(--k-a2) / <alpha-value>)',
        'krypt-pink': 'rgb(var(--k-a3) / <alpha-value>)',
      },
      // The accent as text, and black as a well: on a light page the first is darker and the second a soft grey.
      textColor: { 'krypt-indigo': 'rgb(var(--k-t1) / <alpha-value>)', 'krypt-purple': 'rgb(var(--k-t2) / <alpha-value>)', 'krypt-pink': 'rgb(var(--k-t3) / <alpha-value>)' },
      backgroundColor: { black: 'rgb(var(--k-black, 0 0 0) / <alpha-value>)' },
      // Tailwind's own sizes, times the person's share (Settings, Appearance). rounded-full has none: circles stay round.
      borderRadius: Object.fromEntries(
        Object.entries({ sm: 0.125, DEFAULT: 0.25, md: 0.375, lg: 0.5, xl: 0.75, '2xl': 1, '3xl': 1.5 }).map(([k, rem]) => [k, `calc(${rem}rem * var(--k-round, 1))`]),
      ),
      fontFamily: {
        sans: 'var(--k-font-app)',
        pixel: ['"Press Start 2P"', 'monospace'],
        mono: 'var(--k-font-mono)',
      },
      boxShadow: {
        'krypt-glow': '0 0 24px rgb(var(--k-a2) / 0.35)',
        'krypt-card': '0 8px 30px rgb(0 0 0 / calc(0.45 * var(--k-shade, 1)))',
      },
      backgroundImage: {
        'krypt-gradient':
          'linear-gradient(90deg, rgb(var(--k-a1)) 0%, rgb(var(--k-a2)) 50%, rgb(var(--k-a3)) 100%)',
        'krypt-radial':
          'radial-gradient(700px circle at 18% 0%, rgb(var(--k-a2) / 0.18), transparent 60%)',
      },
      animation: {
        'kip-land': 'kip-land 0.75s cubic-bezier(0.3, 0.9, 0.4, 1) both',
        rise: 'rise 0.5s ease-out both',
        'gradient-x': 'gradient-x 8s ease infinite',
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        // The breath of `animate-pulse` for what is big or up for a moment: that one is drawn 8 times a second (src/lib/beat.ts), this one at the screen's rate.
        glow: 'glow 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'fade-in': 'fade-in 0.15s ease-out both',
        'pop-in': 'pop-in 0.18s cubic-bezier(0.2, 0.9, 0.3, 1.2) both',
        'kip-blink': 'kip-blink 0.32s',
        'kip-look': 'kip-look 1.6s ease-in-out infinite',
        'kip-bob': 'kip-bob 1.8s ease-in-out infinite',
        'kip-float': 'kip-float 4.5s ease-in-out 0.75s infinite',
        'kip-wave': 'kip-wave 0.9s ease-in-out infinite',
        'ping-slow': 'ping-slow 1.2s ease-in-out infinite',
      },
      keyframes: {
        'gradient-x': {
          '0%, 100%': { backgroundPosition: '0% 50%' },
          '50%': { backgroundPosition: '100% 50%' },
        },
        'fade-in': {
          from: { opacity: 0, transform: 'translateY(4px)' },
          to: { opacity: 1, transform: 'translateY(0)' },
        },
        'pop-in': {
          from: { opacity: 0, transform: 'scale(0.95)' },
          to: { opacity: 1, transform: 'scale(1)' },
        },
        // Kip's face in the island: his eyes blink, and glance around while he works.
        'kip-blink': { '0%, 100%': { transform: 'scaleY(1)' }, '37.5%': { transform: 'scaleY(0.1)' } },
        'kip-look': { '0%, 100%': { transform: 'translateX(0)' }, '30%': { transform: 'translateX(-2px)' }, '65%': { transform: 'translateX(2px)' } },
        'kip-bob': { '0%, 100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-4px)' } },
        'kip-float': { '0%, 100%': { transform: 'none' }, '25%': { transform: 'translateY(-10px) rotate(-3deg)' }, '50%': { transform: 'translateY(0)' }, '75%': { transform: 'translateY(-10px) rotate(3deg)' } },
        'kip-wave': { '0%, 100%': { transform: 'scaleY(0.25)' }, '50%': { transform: 'scaleY(1)' } },
        // The setup guide's last page: Kip drops in and settles, the words come up after him.
        'kip-land': { '0%': { opacity: 0, transform: 'translateY(-120px) scale(0.8)' }, '55%': { opacity: 1, transform: 'translateY(10px) scale(1.05, 0.94)' }, '78%': { transform: 'translateY(-6px) scale(0.98, 1.02)' }, '100%': { opacity: 1, transform: 'none' } },
        rise: { from: { opacity: 0, transform: 'translateY(14px)' }, to: { opacity: 1, transform: 'none' } },
        glow: { '50%': { opacity: 0.5 } },
        'ping-slow': { '0%, 100%': { opacity: 1 }, '50%': { opacity: 0.35 } },
      },
    },
  },
  plugins: [plugin(({ addBase }) => addBase({ 'html.look-light': light, '.k-dark': Object.fromEntries(Object.keys(light).map((k) => [k, 'initial'])) }))],
};
