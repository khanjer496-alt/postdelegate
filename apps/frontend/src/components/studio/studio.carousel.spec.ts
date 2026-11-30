import '../../../../../test/dom';
import React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from '@testing-library/react';
import type { CarouselSlide, StudioProject } from './use.studio';
import type { StudioStockPicked } from './studio.stock';

const mockFetch = jest.fn();
const mockImport = jest.fn();

jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT:
    () =>
    (_key: string, text: string, options: Record<string, string> = {}) =>
      text.replace(/{{(\w+)}}/g, (match, name) => options[name] ?? match),
}));
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));
jest.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: jest.fn() }),
}));
jest.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: jest.fn() }),
}));
jest.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({}),
}));
jest.mock('@gitroom/frontend/components/media/media.component', () => ({}));
jest.mock('@gitroom/frontend/components/settings/connect.ai.key', () => ({}));
jest.mock('@gitroom/frontend/components/studio/use.studio', () => ({
  useStudioAi: () => ({ data: { connected: true } }),
  useStudioStock: () => ({
    data: { providers: [{ identifier: 'unsplash', name: 'Unsplash' }] },
  }),
}));
jest.mock('@gitroom/frontend/components/studio/studio.stock', () => ({
  useStudioStockImport: () => mockImport,
}));
jest.mock('@gitroom/frontend/components/studio/studio.preview', () => ({
  studioFontStyle: () => ({}),
}));
jest.mock('@gitroom/frontend/components/studio/studio.settings', () => ({
  Segmented: ({
    label,
    onChange,
  }: {
    label: string;
    onChange: (value: string) => void;
  }) =>
    label === 'Background'
      ? React.createElement(
          'button',
          { onClick: () => onChange('ai') },
          'Set AI background'
        )
      : null,
  StyleSelect: () => null,
}));
jest.mock('@gitroom/frontend/components/studio/studio.render.panel', () => ({
  StudioRenderPanel: ({ missing }: { missing?: string }) =>
    React.createElement(
      'div',
      { 'data-testid': 'render-requirement' },
      missing
    ),
}));

import { StudioCarouselEditor } from './studio.carousel';

const photo = (id: string): StudioStockPicked => ({
  id,
  path: `https://example.test/${id}.jpg`,
  credit: `Credit ${id}`,
});

function studio(slides: CarouselSlide[]) {
  return render(
    React.createElement(StudioCarouselEditor, {
      project: {
        id: 'project',
        name: 'Carousel',
        spec: { slides, brief: 'Test carousel' },
      } as StudioProject,
      onChanged: jest.fn(),
    })
  );
}

const slide = (text: string): CarouselSlide => ({
  text,
  photoQuery: text,
  background: { color: '#123456' },
});

function pendingPhoto() {
  let resolve!: (result: StudioStockPicked) => void;
  const promise = new Promise<StudioStockPicked>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

beforeEach(() => {
  mockImport.mockReset().mockImplementation(async (_provider, id) => photo(id));
  mockFetch.mockReset().mockImplementation(async (path: string) => ({
    ok: true,
    json: async () => ({
      photos: path.startsWith('/studio/stock/search?')
        ? ['one', 'one', 'two', 'three'].map((id) => ({ id, author: 'Artist' }))
        : [],
    }),
  }));
});
afterEach(cleanup);

it('fills the original slide after reordering and skips newer edits and replacements', async () => {
  const first = pendingPhoto();
  mockImport.mockReturnValueOnce(first.promise);
  const view = studio([slide('First'), slide('Second'), slide('Third')]);
  const thumbnail = (n: number) =>
    view.getByRole('button', { name: `Slide ${n}` });

  fireEvent.click(
    view.getByRole('button', { name: 'Add a stock photo to 3 slides' })
  );
  await waitFor(() =>
    expect(mockImport).toHaveBeenCalledWith('unsplash', 'one')
  );

  fireEvent.click(view.getByRole('button', { name: 'Move later' }));
  fireEvent.click(thumbnail(1));
  fireEvent.change(view.getByLabelText('Text'), {
    target: { value: 'Edited second' },
  });
  fireEvent.click(thumbnail(3));
  fireEvent.click(view.getByRole('button', { name: 'Remove' }));
  fireEvent.click(view.getByRole('button', { name: 'Add a slide' }));

  await act(async () => first.resolve(photo('one')));

  expect(thumbnail(1).textContent).toContain('Edited second');
  expect(thumbnail(1).querySelector('img')).toBeNull();
  expect(thumbnail(2).textContent).toContain('First');
  expect(thumbnail(2).querySelector('img')?.getAttribute('src')).toBe(
    photo('one').path
  );
  expect(thumbnail(3).querySelector('img')).toBeNull();
  expect(mockImport).toHaveBeenCalledTimes(1);
});

it('shows larger previews of all slides and opens the chosen slide for editing', () => {
  const second = {
    ...slide('Second'),
    background: {
      mediaId: 'picture',
      path: 'https://example.test/slide-picture.jpg',
    },
    blocks: [{ text: 'Extra text' }],
  };
  const view = studio([slide('First'), second, slide('Third')]);
  const openOverview = view.getByRole('button', { name: 'View all slides' });
  expect(view.queryByRole('region', { name: 'All slides' })).toBeNull();

  fireEvent.click(openOverview);
  const overview = within(view.getByRole('region', { name: 'All slides' }));
  expect(document.activeElement).toBe(overview.getByRole('heading'));
  const cards = overview.getAllByRole('button', { name: /Edit slide/ });
  expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual([
    'Edit slide 1',
    'Edit slide 2',
    'Edit slide 3',
  ]);
  expect(cards[0].getAttribute('aria-current')).toBe('true');
  const overviewWidth = parseInt(
    cards[1].querySelector('div')?.style.width || '',
    10
  );
  const thumbnail = view.getByRole('button', { name: 'Slide 2' });
  const thumbnailWidth = parseInt(
    thumbnail.querySelector('div')?.style.width || '',
    10
  );
  expect(overviewWidth).toBeGreaterThan(thumbnailWidth);
  expect(cards[1].querySelector('img')?.getAttribute('src')).toBe(
    second.background.path
  );
  expect(within(cards[1]).getByText('Extra text')).toBeTruthy();

  fireEvent.click(cards[1]);
  expect(view.queryByRole('region', { name: 'All slides' })).toBeNull();
  const editor = view.getByRole('heading', { name: 'Slide 2' });
  expect(document.activeElement).toBe(editor);
  expect((view.getByLabelText('Text') as HTMLTextAreaElement).value).toBe(
    'Second'
  );
  expect(thumbnail.getAttribute('aria-current')).toBe('true');
  expect(mockFetch).not.toHaveBeenCalled();
});

it('closes the overview without changing the selected slide', () => {
  const view = studio([slide('First'), slide('Second')]);
  const trigger = view.getByRole('button', { name: 'View all slides' });
  fireEvent.click(trigger);
  const overview = within(view.getByRole('region', { name: 'All slides' }));
  fireEvent.click(overview.getByRole('button', { name: 'Close overview' }));
  expect(view.queryByRole('region', { name: 'All slides' })).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(
    view.getByRole('button', { name: 'Slide 1' }).getAttribute('aria-current')
  ).toBe('true');
  expect(mockFetch).not.toHaveBeenCalled();
});

it('keeps a manually changed background even after its stock import has finished', async () => {
  const second = pendingPhoto();
  mockImport
    .mockResolvedValueOnce(photo('one'))
    .mockReturnValueOnce(second.promise);
  const view = studio([slide('First'), slide('Second')]);

  fireEvent.click(
    view.getByRole('button', { name: 'Add a stock photo to 2 slides' })
  );
  await waitFor(() =>
    expect(mockImport).toHaveBeenNthCalledWith(2, 'unsplash', 'two')
  );

  fireEvent.click(view.getByRole('button', { name: 'Set AI background' }));
  await act(async () => second.resolve(photo('two')));

  const first = view.getByRole('button', { name: 'Slide 1' });
  expect(within(first).getByText('AI picture')).toBeTruthy();
  expect(first.querySelector('img')).toBeNull();
  expect(
    view
      .getByRole('button', { name: 'Slide 2' })
      .querySelector('img')
      ?.getAttribute('src')
  ).toBe(photo('two').path);
  expect(mockImport).toHaveBeenCalledTimes(2);
  expect(
    mockFetch.mock.calls.filter(([path]) =>
      path.startsWith('/studio/stock/search?')
    )
  ).toHaveLength(1);

  view.unmount();
  const request = mockFetch.mock.calls
    .filter(
      ([path, options]) =>
        path === '/studio/projects/project' && options?.method === 'PUT'
    )
    .at(-1)?.[1];
  expect(request).toBeDefined();
  expect(JSON.parse(request.body).spec.slides).toEqual([
    { ...slide('First'), background: { ai: true } },
    {
      ...slide('Second'),
      background: {
        mediaId: 'two',
        path: photo('two').path,
        credit: 'Credit two',
      },
    },
  ]);
});

it('allows slides made of extra text blocks while rejecting whitespace-only blocks', () => {
  const block = (text: string): CarouselSlide => ({
    background: { color: '#123456' },
    blocks: [{ text }],
  });
  const withText = studio([block('First text'), block('Second text')]);
  expect(withText.getByTestId('render-requirement').textContent).toBe('');
  withText.unmount();

  const blankSlide = studio([block('First text'), block('  ')]);
  expect(blankSlide.getByTestId('render-requirement').textContent).toBe(
    'Slide 2 is empty: write its text or give it a picture'
  );
  blankSlide.unmount();

  const blank = studio([block(' '), block('  ')]);
  expect(blank.getByTestId('render-requirement').textContent).toBe(
    'Write the text of the slides'
  );
});
