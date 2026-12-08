// Tailwind v4 只用來服務 src/components/liquid-glass/（玻璃元件的內部樣式就是 Tailwind class）。
// 其餘頁面的樣式仍然是 src/app/globals.css 裡手寫的 CSS。
const config = {
  plugins: {
    '@tailwindcss/postcss': {},
  },
};

export default config;
