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
    <html lang="zh-Hant-TW">
      <body>
        <UiProvider>{children}</UiProvider>
        {isDemoMode() && <DemoBanner />}
      </body>
    </html>
  );
}
