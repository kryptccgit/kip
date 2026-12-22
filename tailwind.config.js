/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Krypt brand tokens — see KRYPT-BRANDING.md §2. The accent and the void follow the person's look
        // (Settings, Appearance; src/lib/look.ts): CSS variables, defaulting to the brand's own values.
        'krypt-black': '#000000',
        'krypt-void': 'var(--k-void)',
        'krypt-surface': '#141419',
        'krypt-panel': '#11111A',
        'krypt-muted': '#A1A1AA',
        'krypt-indigo': 'rgb(var(--k-a1) / <alpha-value>)',
        'krypt-purple': 'rgb(var(--k-a2) / <alpha-value>)',
        'krypt-pink': 'rgb(var(--k-a3) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['"Chakra Petch"', 'Inter', 'system-ui', 'sans-serif'],
        pixel: ['"Press Start 2P"', 'monospace'],
        mono: 'var(--k-font-mono)',
      },
      boxShadow: {
        'krypt-glow': '0 0 24px rgb(var(--k-a2) / 0.35)',
        'krypt-card': '0 8px 30px rgba(0, 0, 0, 0.45)',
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
        'fade-in': 'fade-in 0.25s ease-out both',
        'pop-in': 'pop-in 0.18s cubic-bezier(0.2, 0.9, 0.3, 1.2) both',
        'kip-blink': 'kip-blink 4s infinite',
        'kip-look': 'kip-look 1.6s ease-in-out infinite',
        'kip-bob': 'kip-bob 1.8s ease-in-out infinite',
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
        'kip-blink': { '0%, 92%, 100%': { transform: 'scaleY(1)' }, '95%': { transform: 'scaleY(0.1)' } },
        'kip-look': { '0%, 100%': { transform: 'translateX(0)' }, '30%': { transform: 'translateX(-2px)' }, '65%': { transform: 'translateX(2px)' } },
        'kip-bob': { '0%, 100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-4px)' } },
        'kip-wave': { '0%, 100%': { transform: 'scaleY(0.25)' }, '50%': { transform: 'scaleY(1)' } },
        // The setup guide's last page: Kip drops in and settles, the words come up after him.
        'kip-land': { '0%': { opacity: 0, transform: 'translateY(-120px) scale(0.8)' }, '55%': { opacity: 1, transform: 'translateY(10px) scale(1.05, 0.94)' }, '78%': { transform: 'translateY(-6px) scale(0.98, 1.02)' }, '100%': { opacity: 1, transform: 'none' } },
        rise: { from: { opacity: 0, transform: 'translateY(14px)' }, to: { opacity: 1, transform: 'none' } },
        'ping-slow': { '0%, 100%': { opacity: 1 }, '50%': { opacity: 0.35 } },
      },
    },
  },
  plugins: [],
};
