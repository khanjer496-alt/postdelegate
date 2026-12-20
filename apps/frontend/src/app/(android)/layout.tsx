import type { Metadata } from 'next';
import '../global.scss';

export const metadata: Metadata = {
  title: 'PostDelegate Android sign-in',
  robots: { index: false, follow: false },
};

export { default } from '@gitroom/frontend/components/auth/native.auth.layout';
