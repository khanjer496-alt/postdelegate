import { parseArgs } from 'util';
import { ErasureOptions } from '@gitroom/nestjs-libraries/database/prisma/erasure/erasure.service';
import { validIosRequestId } from '@gitroom/nestjs-libraries/database/prisma/erasure/ios-request';

export const ERASE_ACCOUNT_USAGE = `Usage: erase-account --email <email> [--org <organization id>] [options]
       erase-account --ios-review <id> [--dry-run | --confirm <id>]
       erase-account --ios-request <id> [--dry-run | --confirm <id> [--notify-complete <receipt filename>]]

Permanently erases a person's PostDelegate data on a verified request.
Dry run is the default: nothing is written without --confirm.

  --email <email>          account email (all accounts with it, also ones removed from the app)
  --ios-request <id>       verified iPhone request, one closed account and its private workspaces
  --ios-review <id>        check pending consent, or with --confirm close only when safe
  --notify-complete <file> after verifying the completed receipt, send the completion notice only
  --org <id>               limit to one organization of that person; the user rows are kept
  --dry-run                print the per-table plan only (default)
  --confirm <value>        run for real; must repeat the --email, or the --org id when --org is used
  --allow-superadmin       allow erasing a platform super admin
  --allow-ownerless-orgs   allow leaving a shared workspace without an owner
  --skip-provider-revocation
                           erase channel credentials without revoking provider authorization
  --receipt-dir <dir>      where the JSON receipt is written (default /config/erasure-receipts)
  --help
`;

// Throws on unknown or malformed flags; the caller prints the message and the usage
export const parseEraseAccountArgs = (
  argv: string[]
): ErasureOptions & {
  help?: boolean;
  notifyComplete?: string;
  iosReviewId?: string;
} => {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    strict: true,
    options: {
      email: { type: 'string' },
      'ios-request': { type: 'string' },
      'ios-review': { type: 'string' },
      'notify-complete': { type: 'string' },
      org: { type: 'string' },
      confirm: { type: 'string' },
      'dry-run': { type: 'boolean' },
      'allow-superadmin': { type: 'boolean' },
      'allow-ownerless-orgs': { type: 'boolean' },
      'skip-provider-revocation': { type: 'boolean' },
      'receipt-dir': { type: 'string' },
      help: { type: 'boolean' },
    },
  });

  if (values.help) {
    return { email: '', help: true };
  }
  const iosRequestId = values['ios-request'];
  const notifyComplete = values['notify-complete'];
  const iosReviewId = values['ios-review'];
  if (iosReviewId !== undefined) {
    if (
      !validIosRequestId(iosReviewId) ||
      Object.keys(values).some(
        (key) => !['ios-review', 'confirm', 'dry-run'].includes(key)
      ) ||
      (values.confirm !== undefined && values.confirm !== iosReviewId)
    ) {
      throw new Error(
        'Review accepts only a valid id and a matching confirmation or dry run'
      );
    }
    return {
      iosReviewId,
      confirm: values.confirm,
      dryRun: !!values['dry-run'],
    };
  }
  if (iosRequestId !== undefined || notifyComplete !== undefined) {
    if (
      !validIosRequestId(iosRequestId || '') ||
      values.email !== undefined ||
      values.org !== undefined ||
      values['receipt-dir'] !== undefined ||
      values['allow-superadmin'] ||
      values['allow-ownerless-orgs'] ||
      values['skip-provider-revocation']
    ) {
      throw new Error('A valid --ios-request id without overrides is required');
    }
    if (
      notifyComplete !== undefined &&
      (!/^erasure-[a-z0-9T.Z-]+\.json$/.test(notifyComplete) ||
        values.confirm !== iosRequestId ||
        values['dry-run'])
    ) {
      throw new Error(
        'Notification requires the completed receipt filename and --confirm <request id>'
      );
    }
    return {
      iosRequestId,
      notifyComplete,
      confirm: values.confirm,
      dryRun: !!values['dry-run'],
    };
  }
  if (!values.email) {
    throw new Error('--email is required');
  }

  return {
    email: values.email,
    orgId: values.org,
    confirm: values.confirm,
    dryRun: !!values['dry-run'],
    allowSuperAdmin: !!values['allow-superadmin'],
    allowOwnerlessOrgs: !!values['allow-ownerless-orgs'],
    skipProviderRevocation: !!values['skip-provider-revocation'],
    receiptDir: values['receipt-dir'],
  };
};
