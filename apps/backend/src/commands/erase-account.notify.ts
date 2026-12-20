import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import type { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import type { ErasureReport } from '@gitroom/nestjs-libraries/database/prisma/erasure/erasure.service';
import { IosErasureQueue } from '@gitroom/nestjs-libraries/database/prisma/erasure/ios-request';

// A separate explicit operator action after reviewing all receipts and
// storage follow-ups. Never put the recipient on the command line or in logs.
export async function sendErasureCompletion(
  id: string,
  filename: string,
  mail: EmailService,
  root = '/config'
) {
  if (!/^erasure-[a-z0-9T.Z-]+\.json$/.test(filename))
    throw new Error('Invalid receipt name');
  const queue = new IosErasureQueue(root);
  const request = await queue.read(id);
  const file = await open(
    join(root, 'erasure-receipts', filename),
    constants.O_RDONLY | constants.O_NOFOLLOW
  );
  try {
    const stat = await file.stat();
    if (
      !stat.isFile() ||
      stat.uid !== process.getuid() ||
      (stat.mode & 0o777) !== 0o600
    ) {
      throw new Error('Unsafe receipt');
    }
    const report: ErasureReport = JSON.parse(await file.readFile('utf8'));
    if (
      report.iosRequestId !== id ||
      report.scope !== 'ios-account' ||
      report.mode !== 'erase' ||
      report.status !== 'completed' ||
      !report.finishedAt ||
      report.users.length !== 1 ||
      report.users[0].id !== request.userId ||
      report.users[0].status !== 'erased' ||
      report.organizations.some(
        (o) => o.status !== 'erased' || !request.ownedIds.includes(o.id)
      )
    ) {
      throw new Error('Receipt does not confirm this iOS erasure');
    }
  } finally {
    await file.close();
  }
  const { EMAIL_FROM_NAME, EMAIL_FROM_ADDRESS } = process.env;
  if (
    !mail.hasProvider() ||
    !EMAIL_FROM_NAME ||
    !EMAIL_FROM_ADDRESS ||
    !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(request.email)
  ) {
    throw new Error('Completion email unavailable. Request retained.');
  }
  try {
    await mail.emailService.sendEmail(
      request.email,
      'Your PostDelegate account deletion is complete',
      '<p>We completed the account deletion you requested in the PostDelegate iPhone app. Shared workspaces and posts already published to other services remain. We keep records required by law. Backup copies expire on the schedule in our privacy policy.</p>',
      EMAIL_FROM_NAME,
      EMAIL_FROM_ADDRESS
    );
  } catch {
    throw new Error('Completion email failed. Request retained for retry.');
  }
  await queue.remove(id);
}
