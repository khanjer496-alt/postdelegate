'use client';
import { useForm, SubmitHandler, FormProvider } from 'react-hook-form';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import Link from 'next/link';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { useEffect, useMemo, useState } from 'react';
import { classValidatorResolver } from '@hookform/resolvers/class-validator';
import { PASSWORD_COMMON, PASSWORD_LENGTH } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { ForgotReturnPasswordDto } from '@gitroom/nestjs-libraries/dtos/auth/forgot-return.password.dto';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { errorMessage } from '@gitroom/frontend/components/launches/import/import.posts.modal';
type Inputs = {
  password: string;
  repeatPassword: string;
  token: string;
};
export function ForgotReturn({ token }: { token: string }) {
  const [loading, setLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const t = useT();
  const [state, setState] = useState(false);
  const resolver = useMemo(() => {
    return classValidatorResolver(ForgotReturnPasswordDto);
  }, []);
  const form = useForm<Inputs>({
    resolver,
    mode: 'onChange',
    defaultValues: {
      token,
    },
  });
  const fetchData = useFetch();
  const onSubmit: SubmitHandler<Inputs> = async (data) => {
    setLoading(true);
    try {
      const response = await fetchData('/auth/forgot-return', {
        method: 'POST',
        body: JSON.stringify({
          ...data,
        }),
      });
      if (!response.ok) {
        form.setError('password', {
          type: 'manual',
          // a 400 carries the password rule that failed
          message:
            response.status === 429
              ? t(
                  'too_many_attempts',
                  'Too many attempts. Please wait a few minutes and try again.'
                )
              : await errorMessage(
                  response,
                  t('error_occurred', 'An error occurred. Please try again.')
                ),
        });
        return false;
      }
      const { reset } = await response.json().catch(() => ({ reset: false }));
      // success only when the password really changed
      if (!reset) {
        form.setError('password', {
          type: 'manual',
          message: t('password_reset_link_expired', 'Your password reset link has expired. Please try again.'),
        });
        return false;
      }
      setState(true);
    } catch (e) {
      form.setError('password', {
        type: 'manual',
        message: t('error_occurred', 'An error occurred. Please try again.'),
      });
    } finally {
      setLoading(false);
    }
  };
  return (
    <FormProvider {...form}>
      <form method="post" action="/auth/forgot" onSubmit={form.handleSubmit(onSubmit)}>
        <div>
          <h1 className="text-3xl font-bold text-start mb-4 cursor-pointer">
            {t('forgot_password_1', 'Forgot Password')}
          </h1>
        </div>
        {!state ? (
          <>
            <div className="space-y-4 text-textColor">
              <Input
                id="reset-password"
                aria-describedby="reset-password-help reset-password-error"
                error={form.formState.errors.password?.type === 'newPassword'
                  ? form.formState.errors.password.message === PASSWORD_COMMON
                    ? t('password_too_common', PASSWORD_COMMON)
                    : t('signup_password_rules', PASSWORD_LENGTH)
                  : undefined}
                label="New Password"
                translationKey="label_new_password"
                {...form.register('password')}
                type="password"
                autoComplete="new-password"
                placeholder={t('label_password', 'Password')}
              />
              <p id="reset-password-help" className="text-[13px] text-textItemBlur">
                {t('signup_password_rules', PASSWORD_LENGTH)}
              </p>
              <Input
                label="Repeat Password"
                translationKey="label_repeat_password"
                {...form.register('repeatPassword')}
                type="password"
                autoComplete="new-password"
                placeholder={t('label_repeat_password', 'Repeat Password')}
              />
            </div>
            <div className="text-center mt-6">
              <div className="w-full flex">
                <Button type="submit" disabled={!hydrated || loading} className="flex-1" loading={loading}>
                  {t('change_password', 'Change Password')}
                </Button>
              </div>
              <p className="mt-4 text-sm">
                <Link href="/auth/login" className="underline cursor-pointer">
                  {t('go_back_to_login', 'Go back to login')}
                </Link>
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="text-start mt-6">
              {t(
                'we_successfully_reset_your_password_you_can_now_login_with_your',
                'We successfully reset your password. You can now login with your'
              )}
            </div>
            <p className="mt-4 text-sm">
              <Link href="/auth/login" className="underline cursor-pointer">
                {t('go_back_to_login', 'Go back to login')}
              </Link>
            </p>
          </>
        )}
      </form>
    </FormProvider>
  );
}
