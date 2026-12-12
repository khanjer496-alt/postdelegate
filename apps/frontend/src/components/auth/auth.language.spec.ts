import React from 'react';
import { renderToString } from 'react-dom/server';
import { VariableContextComponent } from '@gitroom/react/helpers/variable.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { getT } from '@gitroom/react/translation/get.translation.service.backend';
import i18next from '@gitroom/react/translation/i18next';

function FirstScreen() {
  const t = useT();
  return React.createElement('h1', null, t('sign_up', 'Sign Up'));
}

it('uses the request language on the server without changing another request', async () => {
  if (!i18next.isInitialized)
    await new Promise<void>((done) => i18next.on('initialized', () => done()));
  const languageBefore = i18next.language;
  for (const language of ['ar', 'es', 'de', 'it', 'pt', 'fr', 'en']) {
    const t = await getT(undefined, { lng: language });
    const html = renderToString(
      React.createElement(
        VariableContextComponent,
        { language } as any,
        React.createElement(FirstScreen)
      )
    );
    expect(html).toBe(
      renderToString(React.createElement('h1', null, t('sign_up')))
    );
    expect(i18next.language).toBe(languageBefore);
    if (language !== 'en') expect(html).not.toContain('Sign Up');
    expect(i18next.dir(language)).toBe(language === 'ar' ? 'rtl' : 'ltr');
  }
});
