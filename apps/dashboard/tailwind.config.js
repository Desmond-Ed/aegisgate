/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        noc: {
          canvas: '#090C12',
          surface: '#0E131B',
          elevated: '#131A26',
          border: '#1E2736',
          muted: '#64748B',
        },
      },
    },
  },
  plugins: [],
};
