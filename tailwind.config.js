const plum = {
  DEFAULT: '#40132a',
  50: '#fff3f8',
  100: '#ffe0ed',
  200: '#f7bdcf',
  300: '#dc7c9c',
  400: '#98556f',
  500: '#81465f',
  600: '#74324e',
  700: '#632641',
  800: '#511831',
  900: '#40132a',
};

// Separate readable foregrounds and solid actions from decorative tints and borders.
const actionColors = ({ theme }) => {
  const colors = theme('colors');
  const actions = { brand: { 400: colors.brand[500] } };
  for (const name of ['red', 'rose', 'green', 'emerald', 'teal', 'sky', 'orange']) {
    actions[name] = { 400: colors[name][700], 500: colors[name][700], 600: colors[name][800] };
  }
  return actions;
};

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'theme-bg': '#fff4f8',
        'theme-text': '#40132a',
        'theme-primary': '#960539',
        'theme-secondary': '#632641',
        'cool-gray': '#fff4f8',
        'clinical-blue': '#ffe2ed',
        'brand': {
          DEFAULT: '#c81055',
          50: '#fff1f6',
          100: '#ffdae9',
          200: '#ffafce',
          300: '#ff84ae',
          400: '#ec477f',
          500: '#c81055',
          600: '#ad0845',
          700: '#960539',
          800: '#790735',
          900: '#59092e',
        },
        charcoal: plum,
        navy: plum,
        gold: plum,
        cream: '#fff7fa',
        'blush-light': '#ffe4ed',
        'warm-white': '#fffafb',
        'sage-mist': '#ffafce',
        'navy-deep': '#530c2c',
        frost: 'rgba(255,250,252,0.92)',
        'frost-strong': 'rgba(255,255,255,0.97)',
        glacier: '#fffafd',
        'glacier-2': '#ffe6ef',
      },
      textColor: ({ theme }) => {
        const colors = theme('colors');
        const ink = {
          gray: { 400: colors.gray[600], 500: colors.gray[600] },
          charcoal: { 400: plum[500] },
          brand: { 400: colors.brand[600], 500: colors.brand[600] },
        };
        for (const name of ['red', 'rose', 'green', 'emerald', 'teal', 'sky', 'orange', 'amber', 'blue', 'cyan', 'pink']) {
          ink[name] = { 500: colors[name][700], 600: colors[name][800] };
        }
        return ink;
      },
      backgroundColor: actionColors,
      gradientColorStops: actionColors,
      placeholderColor: ({ theme }) => ({
        gray: { 400: theme('colors.gray.600'), 500: theme('colors.gray.600') },
      }),
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        body: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        heading: ['Fraunces', 'Georgia', 'serif'],
        serif: ['"Shippori Mincho B1"', '"Sora"', 'serif'],
        display: ['"Sora"', 'system-ui', 'sans-serif'],
        jp: ['"Shippori Mincho B1"', '"Sora"', 'serif'],
      },
      boxShadow: {
        soft: '0 6px 20px rgba(157, 8, 65, .08)',
        luxury: '0 12px 30px rgba(157, 8, 65, .15)',
        frost: '0 4px 18px rgba(157, 8, 65, .07)',
        glow: '0 6px 18px rgba(200, 16, 85, .2)',
      },
      borderRadius: {
        'none': '0',
        'sm': '0.25rem',
        'DEFAULT': '0.5rem',
        'md': '0.75rem',
        'lg': '1rem',
        'xl': '1.25rem',
        '2xl': '1.5rem',
        'full': '9999px',
      },
      animation: {
        'fadeIn': 'fadeIn 0.6s ease-out',
        'slideUp': 'slideUp 0.5s ease-out',
        'slide-up': 'sheetUp 0.3s ease-out',
        'float': 'float 6s ease-in-out infinite',
        'shimmer': 'shimmer 8s ease-in-out infinite',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        slideUp: {
          '0%': { opacity: '0', transform: 'translateY(20px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        sheetUp: {
          '0%': { transform: 'translateY(100%)' },
          '100%': { transform: 'translateY(0)' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        shimmer: {
          '0%, 100%': { backgroundPosition: '0% 50%' },
          '50%': { backgroundPosition: '100% 50%' },
        },
      },
      backgroundImage: {
        'pepper-gradient': 'linear-gradient(135deg, #1c0709 0%, #3a0c14 55%, #a51f4d 100%)',
        'pepper-gradient-horizontal': 'linear-gradient(90deg, #1c0709 0%, #a51f4d 100%)',
        'glow-veil': 'radial-gradient(ellipse at top, rgba(255,111,165,0.18), transparent 60%)',
      },
    },
  },
  plugins: [],
}
