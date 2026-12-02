import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '../global.scss';

export const metadata: Metadata = {
  title: 'PostDelegate Android sign-in',
  robots: { index: false, follow: false },
};

export default function AndroidLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="dark">
        <main className="flex min-h-dvh items-center justify-center p-4 text-newTextColor">
          <div className="flex w-full max-w-[440px] flex-col gap-6 rounded-[16px] border border-newBorder bg-newBgColorInner p-5 sm:p-8">
            <div className="flex items-center gap-3 font-semibold">
              <img src="/postdelegate-mark.svg" alt="" width="40" height="40" />
              PostDelegate
            </div>
            {children}
          </div>
        </main>
      </body>
    </html>
  );
}
