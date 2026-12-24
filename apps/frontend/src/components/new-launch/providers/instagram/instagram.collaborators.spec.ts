import 'reflect-metadata';
import '../../../../../../../test/dom';
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { IntegrationContext } from '@gitroom/frontend/components/launches/helpers/use.integration';
import InstagramSettings from './instagram.collaborators';

jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
// The wrapper brings in the whole composer, only the settings inside it matter here.
jest.mock('@gitroom/frontend/components/new-launch/providers/high.order.provider', () => ({
  PostComment: {},
  withProvider: ({ SettingsComponent }: any) => SettingsComponent,
}));
jest.mock('@gitroom/frontend/components/new-launch/providers/instagram/instagram.preview', () => ({
  InstagramPreview: () => null,
}));

const Form = () =>
  React.createElement(
    FormProvider,
    useForm({ values: { post_type: 'post' } }) as any,
    React.createElement(InstagramSettings as any)
  );
const settings = (identifier: string) =>
  render(
    React.createElement(
      IntegrationContext.Provider,
      { value: { integration: { identifier } } as any },
      React.createElement(Form)
    )
  );

afterEach(() => cleanup());

it('offers audio on a channel connected with Facebook Login', () => {
  expect(settings('instagram').getByText('Add audio')).toBeTruthy();
});

it('does not show audio on a channel connected with Instagram Login, which cannot use it', () => {
  const ui = settings('instagram-standalone');
  expect(ui.queryAllByText(/audio/i)).toHaveLength(0);
  expect(ui.getByText(/^Trial Reel/)).toBeTruthy();
});
