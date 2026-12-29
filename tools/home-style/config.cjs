module.exports = {
  content: ['./index.html','./js/**/*.{js,mjs}'],
  darkMode: 'class',
  safelist: ['emerald','amber','blue','rose'].map(color=>'bg-'+color+'-500'),
  theme: {
    extend: {
      colors: {
        primary: '#06C755', 'primary-light': '#e6f9ed', background: '#ffffff',
        'input-bg': '#f0f2f8', 'text-main': '#0f172a'
      }
    }
  },
  plugins: [require('@tailwindcss/forms'),require('@tailwindcss/container-queries')]
};
