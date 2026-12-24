/** @jest-environment node */
import { createElement } from 'react';

jest.mock('canvas', () => null);
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'https://app.postdelegate.test',
});
Object.defineProperties(globalThis, {
  window: { configurable: true, value: dom.window },
  document: { configurable: true, value: dom.window.document },
  navigator: { configurable: true, value: dom.window.navigator },
});
const { cleanup, fireEvent, render, screen, waitFor } = require('@testing-library/react');
const { SWRConfig } = require('swr');
import { MediaBox } from './media.component';

const mockFetch = jest.fn();
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mockFetch }));
jest.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: async () => true }));
jest.mock('@gitroom/react/helpers/use.media.directory', () => ({
  useMediaDirectory: () => ({ set: (path: string) => path }),
}));
jest.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: jest.fn() }) }));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
jest.mock('../layout/drop.files', () => ({ DropFiles: ({ children }: any) => children }));
jest.mock('../layout/new-modal', () => ({ useModals: () => ({}) }));
jest.mock('./new.uploader', () => ({
  useUppyUploader: () => ({ on: jest.fn(), off: jest.fn() }),
  UploadProcessing: () => null,
}));
jest.mock('@uppy/react', () => ({ Dashboard: () => null }));
jest.mock('../third-parties/third-party.media-library', () => ({ ThirdPartyMediaLibrary: () => null }));
jest.mock('../ui/icons', () => ({
  ChevronLeftIcon: () => null,
  ChevronRightIcon: () => null,
  PlusIcon: () => null,
  NoMediaIcon: () => null,
  DeleteCircleIcon: ({ onClick }: any) => createElement('button', { onClick }, 'Delete file'),
}));
jest.mock('@gitroom/react/form/button', () => ({}));
jest.mock('@gitroom/react/helpers/video.frame', () => ({}));
jest.mock('../layout/user.context', () => ({}));
jest.mock('../layout/loading', () => ({}));
jest.mock('../launches/helpers/use.values', () => ({}));
jest.mock('../launches/helpers/media.settings.component', () => ({}));
jest.mock('../launches/ai.image', () => ({}));
jest.mock('../launches/ai.video', () => ({}));
jest.mock('../new-launch/store', () => ({}));
jest.mock('../third-parties/third-party.media', () => ({}));
jest.mock('../content-reports/report.button', () => ({}));
jest.mock('react-sortablejs', () => ({}));
jest.mock('next/dynamic', () => () => () => null);

const showLibrary = (count: number) => {
  const files = Array.from({ length: count }, (_, index) => ({
    id: String(index + 1), originalName: `image-${index + 1}.jpg`, path: `/${index + 1}.jpg`,
  }));
  mockFetch.mockImplementation(async (url: string, options?: RequestInit) => {
    if (options?.method === 'DELETE') {
      expect(url).toBe(`/media/${count}`);
      files.pop();
      return { ok: true };
    }
    const page = Number(new URL(url, window.location.origin).searchParams.get('page'));
    const data = { pages: Math.ceil(files.length / 18), results: files.slice((page - 1) * 18, page * 18) };
    return { ok: true, json: async () => data };
  });

  // Use real SWR with its normal two-second deduplication window. A rapid
  // return to page one can reuse its cached count of two pages.
  render(createElement(SWRConfig, {
    value: { provider: () => new Map(), dedupingInterval: 2000, loadingTimeout: 0 },
  }, createElement(MediaBox, { standalone: true, setMedia: jest.fn(), closeModal: jest.fn() })));
};

describe('MediaBox pagination after deletion', () => {
  afterEach(() => {
    cleanup();
    mockFetch.mockReset();
  });
  afterAll(() => dom.window.close());

  it('returns to 18 files and removes Next even if page one is still cached', async () => {
    showLibrary(19);
    fireEvent.click(await screen.findByLabelText('Go to next page'));
    await screen.findByText('image-19.jpg');
    fireEvent.click(screen.getByText('Delete file'));
    await waitFor(() => {
      expect(screen.getAllByAltText('media')).toHaveLength(18);
      expect(screen.queryByLabelText('Go to next page')).toBeNull();
    });
    expect(screen.getByText('image-1.jpg')).toBeTruthy();
    expect(screen.queryByText('image-19.jpg')).toBeNull();
    expect(screen.queryByText("You don't have any media yet")).toBeNull();
    expect(mockFetch).toHaveBeenCalledWith('/media/19', { method: 'DELETE' });
    expect(mockFetch.mock.calls.filter(([, options]) => options?.method === 'DELETE')).toHaveLength(1);
  });

  it('shows the empty library only after deleting the last file', async () => {
    showLibrary(1);
    fireEvent.click(await screen.findByText('Delete file'));
    expect(await screen.findByText("You don't have any media yet")).toBeTruthy();
    expect(screen.queryByLabelText('Go to next page')).toBeNull();
    expect(screen.queryByAltText('media')).toBeNull();
  });
});
