/** @jest-environment node */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { newDayjs, setUserTimezone } from '../layout/set.timezone';
import { WeekViewV2 } from './v2/views.v2';
import { CalendarColumn } from './calendar';

const mockFetch = jest.fn();
const mockToast = jest.fn();
const mockModal = jest.fn();
const mockRefresh = jest.fn();
const mockDrops: Array<(item: any) => Promise<void>> = [];
const mockPost = {
  id: 'p-1', state: 'QUEUE', publishDate: '2026-12-22T09:15:00Z',
  updatedAt: '2026-12-12T10:00:00.000Z',
};
let mockDisplay = 'week';

jest.mock('react-dnd', () => ({
  useDrop: (make: any) => {
    mockDrops.push(make().drop);
    return [{ canDrop: false }, () => {}];
  },
}));
jest.mock('./calendar.context', () => ({
  useCalendar: () => ({
    posts: [mockPost],
    postDates: new Map([[mockPost, newDayjs(mockPost.publishDate)]]),
    startDate: '2026-12-14',
    display: mockDisplay,
    currentHour: newDayjs().startOf('hour'),
    integrations: [{ time: [{ time: 14 * 60 + 30 }] }],
    changeDate: jest.fn(),
    reloadCalendarView: mockRefresh,
  }),
  useNow: () => newDayjs(),
}));
jest.mock('../features/best-times/use.best.times', () => ({
  useBestTimes: () => ({ at: () => undefined }),
}));
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mockFetch }));
jest.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: mockToast }) }));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
jest.mock('../layout/new-modal', () => ({ useModals: () => ({ openModal: mockModal }) }));
jest.mock('../layout/user.context', () => ({ useUser: () => ({}) }));
jest.mock('./add.provider.component', () => ({ useAddProvider: () => jest.fn() }));
jest.mock('./helpers/isuscitizen.utils', () => ({ isUSCitizen: () => false }));
jest.mock('./v2/ui.v2', () => ({}));
jest.mock('./statistics', () => ({}));
jest.mock('./missing-release.modal', () => ({}));
jest.mock('./draft.spread', () => ({}));
jest.mock('./evergreen/evergreen.card', () => ({}));
jest.mock('./creation.method.badge', () => ({}));
jest.mock('../new-launch/add.edit.modal', () => ({}));
jest.mock('../approvals/approval.status.badge', () => ({}));
jest.mock('@gitroom/react/helpers/delete.dialog', () => ({}));
jest.mock('@gitroom/react/helpers/variable.context', () => ({}));
jest.mock('@gitroom/react/helpers/use.media.directory', () => ({}));
jest.mock('@gitroom/react/helpers/safe.image', () => ({}));
jest.mock('@gitroom/react/form/button', () => ({ Button: 'button' }));
jest.mock('@gitroom/helpers/utils/strip.html.validation', () => ({}));

describe('calendar drop targets', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-14T14:10:00Z'));
    setUserTimezone('UTC');
    mockDisplay = 'week';
    mockDrops.length = 0;
    jest.clearAllMocks();
    mockFetch.mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    setUserTimezone(null);
    jest.useRealTimers();
  });

  it('uses the open slot minute for a drop in this hour, without opting into republishing', async () => {
    const html = renderToStaticMarkup(createElement(WeekViewV2));
    expect(html).toContain('Open slot 14:30');
    // The week grid starts on Monday, seven cells per hour.
    await mockDrops[14 * 7](mockPost);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [path, options] = mockFetch.mock.calls[0];
    expect(path).toBe('/posts/p-1/date');
    expect(JSON.parse(options.body)).toEqual({
      date: '2026-12-14T14:30:00.000Z',
      action: 'schedule',
      expectedUpdatedAt: mockPost.updatedAt,
    });
    expect(mockModal).not.toHaveBeenCalled();
  });

  it('rejects a slot that has passed since the calendar rendered', async () => {
    renderToStaticMarkup(createElement(CalendarColumn, { getDate: newDayjs('2026-12-14T14:30:00') }));
    jest.setSystemTime(new Date('2026-12-14T14:31:00Z'));
    await mockDrops[0](mockPost);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith('Choose a future date and time.', 'warning');
  });

  it('stops if a newer revision appeared during a drag', async () => {
    renderToStaticMarkup(createElement(CalendarColumn, { getDate: newDayjs('2026-12-14T14:30:00') }));
    await mockDrops[0]({ ...mockPost, updatedAt: '2026-12-11T00:00:00.000Z' });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockRefresh).toHaveBeenCalled();
  });

  it('moves to the original clock time on the day chosen in month view', async () => {
    mockDisplay = 'month';
    renderToStaticMarkup(createElement(CalendarColumn, { getDate: newDayjs('2026-12-24').endOf('day') }));
    await mockDrops[0](mockPost);
    expect(JSON.parse(mockFetch.mock.calls[0][1].body).date).toBe('2026-12-24T09:15:00.000Z');
  });
});
