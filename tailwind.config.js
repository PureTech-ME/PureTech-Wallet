/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './index.html',
    './js/**/*.js'
  ],
  theme: {
    extend: {
      colors: {
        canvas: 'rgb(var(--rgb-bg) / <alpha-value>)',
        surface: 'rgb(var(--rgb-card) / <alpha-value>)',
        well: 'rgb(var(--rgb-muted) / <alpha-value>)',
        hairline: 'rgb(var(--rgb-border) / <alpha-value>)',
        ink: 'rgb(var(--rgb-fg) / <alpha-value>)',
        subink: 'rgb(var(--rgb-muted-fg) / <alpha-value>)',
        brand: {
          50: 'rgb(var(--rgb-brand-50) / <alpha-value>)',
          100: 'rgb(var(--rgb-brand-100) / <alpha-value>)',
          400: 'rgb(var(--rgb-brand-400) / <alpha-value>)',
          500: 'rgb(var(--rgb-brand-500) / <alpha-value>)',
          600: 'rgb(var(--rgb-brand-600) / <alpha-value>)',
          700: 'rgb(var(--rgb-brand-700) / <alpha-value>)',
          900: 'rgb(var(--rgb-brand-900) / <alpha-value>)'
        },
        copper: {
          400: 'rgb(var(--rgb-copper-400) / <alpha-value>)',
          500: 'rgb(var(--rgb-copper-500) / <alpha-value>)',
          600: 'rgb(var(--rgb-copper-600) / <alpha-value>)'
        },
        ocean: {
          400: 'rgb(var(--rgb-ocean-400) / <alpha-value>)',
          500: 'rgb(var(--rgb-ocean-500) / <alpha-value>)'
        }
      }
    }
  },
  plugins: []
};
