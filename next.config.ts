import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  reactStrictMode: true,
  // 伺服器端套件不要被打包進瀏覽器
  // pglite：示範模式的內嵌資料庫（WASM）。不打包，執行時才從 node_modules 載入（docs/DEMO.md）
  serverExternalPackages: ['postgres', '@electric-sql/pglite'],
  // 部署到 Vercel 時，函式只會帶上「被追蹤到」的檔案。示範模式在執行時讀 db/schema.sql，
  // 也要有 PGlite 的 WASM 與資料檔；明確列出來，不靠自動追蹤猜（路徑是相對專案根目錄的 glob）
  outputFileTracingIncludes: {
    '/**': ['./db/schema.sql', './node_modules/@electric-sql/pglite/dist/*.wasm', './node_modules/@electric-sql/pglite/dist/*.data'],
  },
};

export default nextConfig;
