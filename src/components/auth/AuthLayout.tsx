import Link from 'next/link';
import type { ReactNode } from 'react';
import { Stage } from '../glass/Stage';
import { Surface } from '../glass/Surface';
import { IconBook } from '../icons';

/** 登入、初次設定共用：桌布上正中間一張玻璃面板，只寫「管理後台」 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <Stage>
      <main className="auth">
        <Surface className="auth-card">
          <div className="auth-brand">
            <span className="brand-mark"><IconBook /></span>
            <h1>管理後台</h1>
          </div>
          {children}
        </Surface>
        <Link href="/" className="auth-back">回到聯絡簿</Link>
      </main>
    </Stage>
  );
}
