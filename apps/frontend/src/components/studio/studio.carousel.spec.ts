/** @jest-environment node */
import React from 'react';
import type { CarouselSlide, StudioProject } from './use.studio';
import type { StudioStockPicked } from './studio.stock';

jest.mock('canvas', () => null);
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><body></body></html>', {
  url: 'https://example.test',
});
Object.defineProperties(globalThis, {
  window: { configurable: true, value: dom.window },
  document: { configurable: true, value: dom.window.document },
  navigator: { configurable: true, value: dom.window.navigator },
  HTMLElement: { configurable: true, value: dom.window.HTMLElement },
});
const { act, cleanup, fireEvent, render, waitFor, within } =
  require('@testing-library/react') as typeof import('@testing-library/react');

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
afterAll(() => dom.window.close());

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
