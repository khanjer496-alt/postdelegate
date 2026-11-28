// "Bring your own app" providers: the customer creates their own app on the
// platform and pastes its keys in the connect form. With `oauth` the backend
// starts the OAuth flow against that app
// (POST /integrations/social/:identifier/own-app) and the platform sends them
// back to the redirect uri below, which they register on their app. Without it
// the pasted keys are checked and saved by the provider's authenticate, and the
// redirect uri is only the value the platform's app form asks for.
export const ownAppProviders: Record<
  string,
  {
    platform: string;
    appsUrl: string;
    steps: string[];
    // must match the backend provider: true only for a provider with
    // ownAppCredentials (the /integrations/available `isOwnApp` flag)
    oauth: boolean;
    redirectLabel: string;
    // the values to choose in the platform's app form
    settings?: Array<{ label: string; value: string }>;
    // who pays the platform for the API use, and where its prices are
    pricing?: { note: string; url: string };
  }
> = {
  'reddit-own-key': {
    platform: 'Reddit',
    appsUrl: 'https://www.reddit.com/prefs/apps',
    oauth: true,
    redirectLabel: 'Redirect uri',
    steps: [
      'Open reddit.com/prefs/apps while signed in to the Reddit account you want to post from, and choose "create another app".',
      'Pick "web app", give it a name, and paste the redirect uri below.',
      'Copy the client id (the string under "web app") and the secret into the fields below.',
      'Your own Reddit app is for your personal, non-commercial use under Reddit’s Data API terms.',
    ],
  },
  'x-own-key': {
    platform: 'X',
    appsUrl: 'https://console.x.com',
    oauth: false,
    redirectLabel: 'Callback URL',
    steps: [
      'Open console.x.com signed in with the X account you want to post from, accept the developer agreement if X asks, add API credits to your developer account, and create an app.',
      'In the app’s user authentication settings choose the settings below, paste the callback URL, enter your website, and save.',
      'In "Keys and tokens" copy the API Key and API Key Secret into the first two fields below.',
      'Then generate the Access Token and Access Token Secret, check that they say "Read and write", and paste them into the last two fields. Tokens made before you set Read and write can only read: generate them again.',
      'Press Connect. PostDelegate checks the keys with X and connects the X account the Access Token belongs to.',
    ],
    settings: [
      { label: 'App permissions', value: 'Read and write' },
      { label: 'Type of app', value: 'Web App, Automated App or Bot' },
      { label: 'Website URL', value: 'Your website (any https address)' },
    ],
    pricing: {
      note: 'X charges for every API call, so your X developer account needs API credits before you can connect and post. X bills your developer account for posts, media uploads and the analytics you open or that an AI agent requests; PostDelegate charges nothing for X and does not read your X account in the background for analytics history (auto-repost and auto-plug, if you turn them on, check your posts every few hours and X bills those reads). Check the current rates:',
      url: 'https://docs.x.com/x-api/getting-started/pricing',
    },
  },
};

export const ownAppRedirectUri = (frontEndUrl: string, identifier: string) =>
  `${(frontEndUrl || window.location.origin).replace(/\/$/, '')}/integrations/social/${identifier}`;
