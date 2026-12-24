import { billingChoice } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { internalFetch } from '@gitroom/helpers/utils/internal.fetch';
export const dynamic = 'force-dynamic';
import { Register } from '@gitroom/frontend/components/auth/register';
import { Metadata } from 'next';
import Link from 'next/link';
import { getT } from '@gitroom/react/translation/get.translation.service.backend';
import { LoginWithOidc } from '@gitroom/frontend/components/auth/login.with.oidc';
export const metadata: Metadata = {
  title: `PostDelegate Register`,
  description:
    'Create your PostDelegate account and start a 7-day free trial, no credit card required. Plan, schedule and publish your social posts from one calendar.',
  openGraph: {
    title: 'Start your 7-day free trial',
    description:
      'Create your PostDelegate account and start a 7-day free trial, no credit card required. Plan, schedule and publish your social posts from one calendar.',
    siteName: 'PostDelegate',
  },
};
export default async function Auth(params: {
  searchParams: Promise<{ provider?: string; returnUrl?: string | string[] }>;
}) {
  const t = await getT();
  if (process.env.DISABLE_REGISTRATION === 'true') {
    const canRegister = (
      await (await internalFetch('/auth/can-register')).json()
    ).register;
    const { provider, returnUrl } = await params.searchParams;
    if (!canRegister && !provider) {
      const choice = typeof returnUrl === 'string' && billingChoice(returnUrl);
      return (
        <>
          <LoginWithOidc />
          <div className="text-center">
            {t('registration_is_disabled', 'Registration is disabled')}
            <br />
            <Link
              className="underline hover:font-bold"
              href={
                choice
                  ? {
                      pathname: '/auth/login',
                      query: { returnUrl: choice.path },
                    }
                  : '/auth/login'
              }
            >
              {t('login_instead', 'Login instead')}
            </Link>
          </div>
        </>
      );
    }
  }
  return <Register />;
}
