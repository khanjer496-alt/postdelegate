export interface Web3ProviderInterface {
  // false when this tab could not save the one-time handoff.
  onComplete: (code: string, state: string) => void | false;
  nonce: string;
}
