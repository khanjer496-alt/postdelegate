import { getT } from '@gitroom/react/translation/get.translation.service.backend';

export const dynamic = 'force-dynamic';
import { ReactNode } from 'react';
import { headers } from 'next/headers';
import { headerName, normalizeLanguage } from '@gitroom/react/translation/i18n.config';
import loadDynamic from 'next/dynamic';
import { LogoTextComponent } from '@gitroom/frontend/components/ui/logo-text.component';
import { MantineWrapper } from '@gitroom/react/helpers/mantine.wrapper';
import { Toaster } from '@gitroom/react/toaster/toaster';
import { CookieSettingsButton } from '@gitroom/frontend/components/layout/cookie.consent';
const ReturnUrlComponent = loadDynamic(() => import('./return.url.component'));
export default async function AuthLayout({
  children,
}: {
  children: ReactNode;
}) {
  const t = await getT(undefined, { lng: normalizeLanguage((await headers()).get(headerName)) });

  const [intro, ending] = t('auth_brand_title', 'Plan, publish, and grow with PostDelegate').split('PostDelegate');
  return (
    <MantineWrapper>
      <Toaster />
      <div className="bg-[#080A0F] flex flex-1 p-[12px] gap-[12px] min-h-screen w-screen text-[#F7F7F2]">
        {/*<style>{`html, body {overflow-x: hidden;}`}</style>*/}
        <ReturnUrlComponent />
        <div className="flex flex-col py-[40px] px-[20px] flex-1 lg:w-[600px] lg:flex-none rounded-[16px] ring-1 ring-[#262B37] text-white p-[12px] bg-[#11141C]">
          <div className="w-full max-w-[440px] mx-auto justify-center gap-[20px] h-full flex flex-col text-white">
            <LogoTextComponent />
            <main className="flex">{children}</main>
            <div className="flex gap-[16px] text-[13px] text-[#9299AA]">
              <CookieSettingsButton className="hover:text-white underline underline-offset-2" />
              <a
                href="/source"
                target="_blank"
                rel="noreferrer"
                className="hover:text-white underline underline-offset-2"
              >
                {t('source_code', 'Source code')}
              </a>
            </div>
          </div>
        </div>
        <div className="auth-brand-panel text-[36px] flex-1 pt-[88px] hidden lg:flex flex-col items-center rounded-[16px] ring-1 ring-[#262B37]">
          <div className="text-center font-[800] leading-[1.1] tracking-[-0.035em]">
            {intro}<span className="text-[#C8FF4D]">PostDelegate</span>{ending}
          </div>
        </div>
      </div>
    </MantineWrapper>
  );
}
