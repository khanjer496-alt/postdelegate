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
import { StudioComponent } from './studio.component';

const mockFetch = jest.fn();
const mockOpenModal = jest.fn();
const mockMutate = jest.fn();

jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
jest.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: jest.fn() }),
}));
jest.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: jest.fn(),
}));
jest.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: mockOpenModal }),
}));
jest.mock('@gitroom/frontend/components/studio/use.studio', () => ({
  useStudioTemplates: () => ({
    data: [
      { identifier: 'image-slideshow', title: 'Image slideshow' },
      { identifier: 'carousel', title: 'Carousel' },
    ],
    mutate: mockMutate,
  }),
  useStudioProjects: (showApi: boolean) => ({
    data: [
      { id: 'app', name: 'Launch assets', template: 'carousel' },
      ...(showApi
        ? [
            {
              id: 'assistant',
              name: 'Assistant draft',
              template: 'carousel',
              source: 'api',
            },
          ]
        : []),
    ],
    mutate: mockMutate,
  }),
  useStudioProject: (id?: string) => ({
    data: id ? { id, template: 'carousel' } : undefined,
    mutate: mockMutate,
  }),
}));
jest.mock('@gitroom/frontend/components/studio/studio.carousel', () => ({
  StudioCarouselEditor: ({ project }: { project: { id: string } }) =>
    'Editor for ' + project.id,
}));
jest.mock('@gitroom/frontend/components/studio/studio.editor', () => ({}));
jest.mock('@gitroom/frontend/components/studio/studio.ai.ugc', () => ({}));
jest.mock(
  '@gitroom/frontend/components/studio/studio.carousel.batch',
  () => ({})
);
jest.mock('@gitroom/frontend/components/studio/studio.preview', () => ({
  StudioFonts: () => null,
}));
jest.mock('@gitroom/frontend/components/studio/studio.render.panel', () => ({
  StudioUsageNote: () => null,
}));
jest.mock('@gitroom/frontend/components/studio/studio.media.editor', () => ({
  studioMediaTemplates: {},
}));
jest.mock('@gitroom/frontend/components/studio/studio.schedule', () => ({
  StudioFinishedVideos: () => null,
}));
jest.mock('@gitroom/frontend/components/ui/icons', () => ({
  ChevronDownIcon: () => null,
  ChevronRightIcon: () => null,
  TrashIcon: () => null,
}));

beforeEach(() => {
  mockFetch.mockReset();
  mockOpenModal.mockReset();
  mockMutate.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

it('opens a project, closes the mobile picker and returns to templates', () => {
  const view = render(React.createElement(StudioComponent, {}));
  const picker = view.getByRole('button', { name: 'Projects', exact: true });
  expect(picker.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(picker);
  expect(picker.getAttribute('aria-expanded')).toBe('true');

  fireEvent.click(view.getByRole('button', { name: /^Launch assets/ }));

  expect(picker.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(picker);
  expect(view.getByText('Editor for app')).toBeTruthy();

  fireEvent.click(view.getByRole('button', { name: 'Templates' }));
  expect(view.queryByText('Editor for app')).toBeNull();
  expect(document.activeElement).toBe(
    view.getByRole('heading', { name: 'Templates', level: 2 })
  );
  const gallery = within(view.getByRole('list', { name: 'Templates' }));
  expect(gallery.getAllByRole('button')[0]).toBe(
    gallery.getByRole('button', { name: 'Carousel' })
  );
  fireEvent.click(view.getByRole('button', { name: 'Batch create carousels' }));
  expect(mockOpenModal).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'studio-carousel-batch' })
  );
});

it('shows assistant drafts when opening a direct project link', () => {
  const view = render(
    React.createElement(StudioComponent, { initialProjectId: 'assistant' })
  );
  expect(view.getByText('Editor for assistant')).toBeTruthy();
  const showAssistantDrafts = view.getByRole('switch');
  expect(showAssistantDrafts.getAttribute('aria-checked')).toBe('true');
  expect(
    view
      .getByRole('button', { name: /^Assistant draft/ })
      .getAttribute('aria-current')
  ).toBe('true');
});

it('holds the gallery open and prevents duplicate creation while a template opens', async () => {
  let resolve!: (response: Response) => void;
  mockFetch.mockReturnValueOnce(
    new Promise<Response>((finish) => {
      resolve = finish;
    })
  );
  const view = render(React.createElement(StudioComponent, {}));
  const carousel = view.getByRole('button', { name: 'Carousel' });
  fireEvent.click(carousel);
  fireEvent.click(view.getByRole('button', { name: 'Image slideshow' }));
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(carousel.getAttribute('aria-busy')).toBe('true');
  expect(view.getByText('Creating project…')).toBeTruthy();

  await act(async () => resolve(Response.json({ id: 'new-project' })));
  await waitFor(() =>
    expect(view.getByText('Editor for new-project')).toBeTruthy()
  );
});
