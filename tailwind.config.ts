import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        indigo: {
          50: '#EFF5FF', 100: '#E0EBFE', 200: '#C6D8FB', 300: '#9DBBF5', 400: '#6C97F0',
          500: '#3B76E8', 600: '#2D5FE3', 700: '#1B4DD8', 800: '#153DAE', 900: '#0A2A66', 950: '#071D4B',
        },
        slate: { 50: '#F6F8FC', 100: '#EDF1F8', 200: '#DEE5F0', 300: '#C5CFDF', 400: '#8793AB', 500: '#66728B', 600: '#52607A', 700: '#3A4660', 800: '#1F2A44', 900: '#0F1830' },
        stamp: { DEFAULT: '#0F7B55', soft: '#E7F6EF', ink: '#0B6444' },
        brand: {
          navy: '#0A2A66',
          royal: '#1B4DD8',
          azure: '#3B76E8',
          sky: '#EAF2FF',
          mist: '#F4F8FF',
        },
      },
      fontFamily: {
        sans: ['var(--font-body)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-body)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        landing: ['var(--font-body)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      borderRadius: { control: '0.625rem', surface: '1rem', slip: '0.375rem' },
      boxShadow: {
        card: '0 28px 70px -28px rgba(10, 42, 102, 0.45)',
        pill: '0 10px 30px -18px rgba(10, 42, 102, 0.4)',
        float: '0 -8px 24px -12px rgba(10, 42, 102, 0.28)',
      },
      minHeight: { dvh: '100dvh' },
    },
  },
  plugins: [],
};
export default config;
