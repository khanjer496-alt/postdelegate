jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/content-reports/content.report.service',
  () => ({ ContentReportService: class {} })
);

import { ForbiddenException } from '@nestjs/common';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { AdminContentReportsController } from './admin.content.reports.controller';
import { ContentReportsController } from './content.reports.controller';
import { PublicContentReportsController } from './public.content.reports.controller';

describe('content report route access', () => {
  it('has no workspace or reporter info in the caller-supplied parameters', () => {
    const service = {
      reportWorkspace: jest.fn(),
      listOtherMembers: jest.fn(),
    };
    const controller = new ContentReportsController(service as any);
    const org = { id: 'org-1' } as any;
    const user = { id: 'user-1' } as any;
    const body = { targetType: 'MEDIA', targetId: 'media-1', reason: 'ABUSE' } as const;
    controller.report(org, user, body);
    controller.members(org, user);
    expect(service.reportWorkspace).toHaveBeenCalledWith('org-1', 'user-1', body);
    expect(service.listOtherMembers).toHaveBeenCalledWith('org-1', 'user-1');
  });

  it('only lets a platform super-admin triage reports', () => {
    const service = { list: jest.fn(), updateStatus: jest.fn() };
    const controller = new AdminContentReportsController(service as any);
    const member = { id: 'user-1', isSuperAdmin: false } as any;
    expect(() => controller.list(member, {})).toThrow(ForbiddenException);
    expect(() => controller.updateStatus(member, 'report-1', {
      status: 'RESOLVED',
    })).toThrow(ForbiddenException);
    expect(service.list).not.toHaveBeenCalled();
    expect(service.updateStatus).not.toHaveBeenCalled();

    const ops = { id: 'ops-1', isSuperAdmin: true } as any;
    controller.list(ops, { page: 2 });
    controller.updateStatus(ops, 'report-1', { status: 'RESOLVED' });
    expect(service.list).toHaveBeenCalledWith(2);
    expect(service.updateStatus).toHaveBeenCalledWith('report-1', 'RESOLVED');
  });

  it.each([
    ['workspace', ContentReportsController.prototype.report, 20],
    ['public preview', PublicContentReportsController.prototype.report, 10],
  ] as const)('rate limits %s reports by the trusted client address', (_route, report, limit) => {
    expect(Reflect.getMetadata('__guards__', report)).toContain(
      ThrottlerRealIpGuard
    );
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', report)).toBe(limit);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', report)).toBe(
      10 * 60 * 1000
    );
  });
});
