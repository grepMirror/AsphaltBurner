/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F8FCFF',
        breeze: '#F0F9FF',
        ink: '#0F172A',
      },
      fontFamily: {
        sans: ['"Space Grotesk"', 'ui-sans-serif', 'sans-serif'],
        display: ['"Inter Tight"', 'ui-sans-serif', 'sans-serif'],
      },
      boxShadow: {
        sky: '0 8px 24px -4px rgba(14, 165, 233, 0.16)',
        'sky-sm': '0 3px 12px rgba(14, 165, 233, 0.06)',
      },
      keyframes: {
        arrive: {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        arrive: 'arrive 0.2s ease-out',
      },
    },
  },
  plugins: [],
}
