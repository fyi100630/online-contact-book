import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { DemoBanner } from '@/components/demo/DemoBanner';
import { UiProvider } from '@/components/ui';
import { isDemoMode } from '@/lib/demo/mode';
import '@fontsource-variable/noto-sans-tc';
import './globals.css';

export const metadata: Metadata = {
  title: { default: '班級聯絡簿', template: '%s｜班級聯絡簿' },
  description: '班級作業、考試、繳交與提醒事項',
  robots: { index: false, follow: false },
  referrer: 'same-origin',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#1f1f1f' },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // 讀 headers 讓每一頁都動態產生，Next.js 才能在每次請求套用新的 CSP nonce
  await headers();
  return (
    // suppressHydrationWarning：src/components/glass/boot.ts 在水合（hydration）之前就會在 <html> 上寫 data-glass（玻璃模式），
    // 這是刻意的（CSS 要靠它在第一次繪製前決定外觀）；伺服器端的 HTML 當然沒有。只擋這個元素自己的屬性警告，不影響子樹。
    <html lang="zh-Hant-TW" suppressHydrationWarning>
      <body>
        <UiProvider>{children}</UiProvider>
        {isDemoMode() && <DemoBanner />}
      </body>
    </html>
  );
}
