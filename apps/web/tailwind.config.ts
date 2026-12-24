import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        stadium: {
          bg: 'var(--bg)',
          surface: 'var(--surface)',
          surface2: 'var(--surface-2)',
          border: 'var(--border)',
          text: 'var(--text)',
          muted: 'var(--text-muted)',
        },
        lime: {
          accent: '#C6F432',
        },
        four: '#3B9EFF',
        six: '#A855F7',
        wicket: '#FF4D5E',
      },
      fontFamily: {
        display: ['var(--font-display)', 'system-ui', 'sans-serif'],
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        card: '16px',
      },
      keyframes: {
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        wicketFlash: {
          '0%': { opacity: '0.6' },
          '100%': { opacity: '0' },
        },
        pulseLive: {
          '0%, 100%': { opacity: '1', transform: 'scale(1)' },
          '50%': { opacity: '0.5', transform: 'scale(1.25)' },
        },
      },
      animation: {
        shimmer: 'shimmer 1.6s linear infinite',
        wicketFlash: 'wicketFlash 0.9s ease-out forwards',
        pulseLive: 'pulseLive 1.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
