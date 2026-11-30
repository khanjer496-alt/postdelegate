import '../../../../../test/dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { createElement } from 'react';
import { carouselBlueprints } from '@gitroom/nestjs-libraries/dtos/studio/carousel.blueprints';
import { StudioCarouselBatch } from './studio.carousel.batch';

const mockFetch = jest.fn();
const mockStudioAi = jest.fn();

jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));
jest.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ aiAvailable: false, orgId: 'workspace-1' }),
}));
jest.mock('@gitroom/frontend/components/studio/use.studio', () => ({
  useStudioAi: () => ({ data: mockStudioAi() }),
}));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT:
    () =>
    (_key: string, fallback: string, values: Record<string, string> = {}) =>
      fallback.replace(/{{(\w+)}}/g, (_, field) => values[field]),
}));

const brief = 'Tea shop openings next week';
const slides = [{ text: 'Start here' }, { text: 'Visit us' }];

const projectResponse = (id: number) => Response.json({ id: 'draft-' + id });

function openBatch() {
  const onChanged = jest.fn();
  const onOpenDraft = jest.fn();
  const onClose = jest.fn();
  const result = render(
    createElement(StudioCarouselBatch, {
      onChanged,
      onOpenDraft,
      onClose,
    })
  );
  return { ...result, onChanged, onOpenDraft, onClose };
}

function fillBatch(count: number) {
  fireEvent.change(screen.getByLabelText('Topic or product brief'), {
    target: { value: '   ' + brief + '  ' },
  });
  fireEvent.change(screen.getByLabelText('Number of drafts'), {
    target: { value: String(count) },
  });
}

function generate() {
  fireEvent.click(
    screen.getByRole('button', { name: 'Generate with workspace AI' })
  );
}

function holdResponse() {
  let resolve!: (value: Response) => void;
  const wait = new Promise<Response>((done) => {
    resolve = done;
  });
  return { wait, resolve };
}

beforeEach(() => {
  mockStudioAi.mockReturnValue({ connected: true });
  mockFetch.mockReset();
});

afterEach(cleanup);

it('creates ten separate drafts with different existing blueprints after Generate', async () => {
  let created = 0;
  mockFetch.mockImplementation(async (path: string) => {
    if (path === '/studio/projects') return projectResponse(++created);
    if (path.endsWith('/ai-slides')) return Response.json({ slides });
    return Response.json({});
  });
  const { onChanged, onOpenDraft } = openBatch();
  fillBatch(10);
  expect(mockFetch).not.toHaveBeenCalled();

  generate();
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toBe('10 of 10 drafts ready')
  );
  expect(onChanged).toHaveBeenCalledTimes(1);

  const calls = mockFetch.mock.calls;
  const creates = calls.filter(([path]) => path === '/studio/projects');
  expect(creates).toHaveLength(10);
  for (const [, request] of creates) {
    expect(request.method).toBe('POST');
    expect(JSON.parse(request.body)).toMatchObject({
      template: 'carousel',
      expectedWorkspaceId: 'workspace-1',
    });
  }

  const updates = calls.filter(([, request]) => request.method === 'PUT');
  expect(
    updates.map(([, request]) => JSON.parse(request.body).spec.blueprint)
  ).toEqual(carouselBlueprints.slice(0, 10));
  for (const [, request] of updates) {
    expect(JSON.parse(request.body).spec).toMatchObject({ brief, slides: [] });
  }

  expect(calls).toHaveLength(30);
  const aiWrites = calls.filter(([path]) => path.endsWith('/ai-slides'));
  expect(aiWrites).toHaveLength(10);
  expect(aiWrites.every(([, request]) => request.method === 'POST')).toBe(true);
  fireEvent.click(screen.getAllByRole('button', { name: 'Open draft' })[0]);
  expect(onOpenDraft).toHaveBeenCalledWith('draft-1');
});

it('lets the two current drafts finish and skips queued drafts after Stop', async () => {
  const outstanding = [holdResponse(), holdResponse()];
  let created = 0;
  mockFetch.mockImplementation(async (path: string) => {
    if (path === '/studio/projects') return projectResponse(++created);
    if (path.includes('/draft-1/ai-slides')) return outstanding[0].wait;
    if (path.includes('/draft-2/ai-slides')) return outstanding[1].wait;
    return Response.json({});
  });
  openBatch();
  fillBatch(4);
  generate();
  await waitFor(() =>
    expect(screen.getAllByText('Writing slides')).toHaveLength(2)
  );
  expect(created).toBe(2);

  fireEvent.click(
    screen.getByRole('button', { name: 'Stop after current drafts' })
  );
  await act(async () => {
    outstanding.forEach((request) =>
      request.resolve(Response.json({ slides }))
    );
  });
  expect(screen.getByRole('status').textContent).toBe('2 of 4 drafts ready');
  expect(screen.getAllByText('Not started')).toHaveLength(2);
  expect(created).toBe(2);
});

it('keeps a partially written draft accessible and continues after its individual error', async () => {
  let created = 0;
  mockFetch.mockImplementation(async (path: string) => {
    if (path === '/studio/projects') return projectResponse(++created);
    if (path.includes('/draft-1/ai-slides'))
      return Response.json({}, { status: 500 });
    if (path.endsWith('/ai-slides')) return Response.json({ slides });
    return Response.json({});
  });
  const { onChanged, onOpenDraft } = openBatch();
  fillBatch(2);
  generate();
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toBe('1 of 2 drafts ready')
  );
  const first = screen.getAllByRole('listitem')[0];
  expect(
    within(first).getByText(
      'The brief was saved. Open the draft to check the slides and retry writing if needed.'
    )
  ).toBeTruthy();
  fireEvent.click(within(first).getByRole('button', { name: 'Open draft' }));
  expect(onOpenDraft).toHaveBeenCalledWith('draft-1');
  expect(onChanged).toHaveBeenCalledTimes(1);
});

it('skips further drafts when the existing API returns a rate limit', async () => {
  let created = 0;
  mockFetch.mockImplementation(async (path: string) => {
    if (path === '/studio/projects') return projectResponse(++created);
    if (path.includes('/draft-1/ai-slides'))
      return Response.json({}, { status: 429 });
    if (path.endsWith('/ai-slides')) return Response.json({ slides });
    return Response.json({});
  });
  openBatch();
  fillBatch(3);
  generate();

  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toBe('1 of 3 drafts ready')
  );
  expect(
    screen.getByText(
      'The request limit was reached. Remaining drafts were skipped.'
    )
  ).toBeTruthy();
  expect(created).toBe(2);
});

it('skips further drafts if the authenticated workspace changed', async () => {
  mockFetch.mockResolvedValue(Response.json({}, { status: 409 }));
  openBatch();
  fillBatch(3);
  generate();

  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toBe('0 of 3 drafts ready')
  );
  expect(
    screen.getByText(
      'The active workspace changed. Remaining drafts were skipped.'
    )
  ).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledTimes(2);
  expect(
    mockFetch.mock.calls.every(([path]) => path === '/studio/projects')
  ).toBe(true);
});

it('does not send more requests after the dialog is closed', async () => {
  const pending = holdResponse();
  mockFetch.mockReturnValue(pending.wait);
  const { onChanged, unmount } = openBatch();
  fillBatch(3);
  generate();
  expect(mockFetch).toHaveBeenCalledTimes(2);
  const signal = mockFetch.mock.calls[0][1].signal;
  unmount();

  expect(signal.aborted).toBe(true);
  await act(async () => pending.resolve(projectResponse(1)));
  expect(mockFetch).toHaveBeenCalledTimes(2);
  expect(onChanged).toHaveBeenCalledTimes(1);
});

it('requires a connected workspace AI key before creating drafts', () => {
  mockStudioAi.mockReturnValue({ connected: false });
  openBatch();
  fillBatch(1);
  const button = screen.getByRole('button', {
    name: 'Generate with workspace AI',
  }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  generate();
  expect(mockFetch).not.toHaveBeenCalled();
});
