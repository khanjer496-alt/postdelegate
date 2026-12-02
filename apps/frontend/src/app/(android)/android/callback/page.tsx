import { ClearAndroidCallbackFragment } from './clear-fragment';

export default function AndroidCallbackPage() {
  return (
    <>
      <ClearAndroidCallbackFragment />
      <h1 className="text-2xl font-semibold">
        Return to PostDelegate on Android
      </h1>
      <p className="text-textItemBlur">
        If the app didn’t open, open PostDelegate on your phone and start a
        fresh sign-in request.
      </p>
    </>
  );
}
