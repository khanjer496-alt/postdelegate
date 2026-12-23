import { parseEraseAccountArgs } from './erase-account.args';

describe('parseEraseAccountArgs', () => {
  const id = '8af440bc-7698-476b-86bc-d413c8c31dd1';
  it('isolates pending review from all erasure flags and requires exact confirmation', () => {
    const args = ['--ios-review', id];
    expect(parseEraseAccountArgs(args)).toMatchObject({
      iosReviewId: id,
      confirm: undefined,
    });
    expect(parseEraseAccountArgs([...args, '--confirm', id])).toMatchObject({
      iosReviewId: id,
      confirm: id,
    });
    for (const extra of [
      ['--ios-request', id],
      ['--email', 'wrong@example.test'],
      ['--confirm', 'wrong'],
      ['--skip-provider-revocation'],
      ['--allow-superadmin'],
      ['--notify-complete', 'erasure-abc.json'],
    ])
      expect(() => parseEraseAccountArgs([...args, ...extra])).toThrow();
  });
  it('accepts only an exact iOS request with no alternate targets or overrides', () => {
    expect(parseEraseAccountArgs(['--ios-request', id])).toMatchObject({
      iosRequestId: id,
    });
    const args = [
      '--ios-request',
      id,
      '--confirm',
      id,
      '--notify-complete',
      'erasure-ab12.json',
    ];
    expect(parseEraseAccountArgs(args)).toMatchObject({
      notifyComplete: 'erasure-ab12.json',
    });
    for (const extra of [
      ['--org', 'other'],
      ['--email', 'other@example.com'],
      ['--allow-superadmin'],
      ['--allow-ownerless-orgs'],
      ['--skip-provider-revocation'],
      ['--receipt-dir', '/tmp'],
      ['--notify-complete', 'erasure-ab12.json'],
    ])
      expect(() =>
        parseEraseAccountArgs(['--ios-request', id, ...extra])
      ).toThrow();
    expect(() =>
      parseEraseAccountArgs(['--ios-request', '../invalid'])
    ).toThrow();
    expect(() => parseEraseAccountArgs([...args, '--dry-run'])).toThrow();
    expect(() =>
      parseEraseAccountArgs([...args.slice(0, -1), '../erasure-ab12.json'])
    ).toThrow();
  });

  it('defaults to a dry run without a confirmation', () => {
    expect(parseEraseAccountArgs(['--email', 'a@b.co'])).toMatchObject({
      email: 'a@b.co',
      confirm: undefined,
      orgId: undefined,
      dryRun: false,
      allowSuperAdmin: false,
    });
  });

  it('reads the confirmation, scope and overrides', () => {
    expect(
      parseEraseAccountArgs([
        '--email',
        'a@b.co',
        '--org',
        'org-1',
        '--confirm',
        'org-1',
        '--allow-superadmin',
        '--allow-ownerless-orgs',
        '--skip-provider-revocation',
        '--receipt-dir',
        '/tmp/r',
      ])
    ).toEqual({
      email: 'a@b.co',
      orgId: 'org-1',
      confirm: 'org-1',
      dryRun: false,
      allowSuperAdmin: true,
      allowOwnerlessOrgs: true,
      skipProviderRevocation: true,
      receiptDir: '/tmp/r',
    });
  });

  it('requires an email', () => {
    expect(() => parseEraseAccountArgs([])).toThrow('--email is required');
  });

  it('rejects unknown flags and positionals', () => {
    expect(() =>
      parseEraseAccountArgs(['--email', 'a@b.co', '--force'])
    ).toThrow();
    expect(() => parseEraseAccountArgs(['--email', 'a@b.co', 'x'])).toThrow();
  });

  it('answers --help without an email', () => {
    expect(parseEraseAccountArgs(['--help']).help).toBe(true);
  });
});
