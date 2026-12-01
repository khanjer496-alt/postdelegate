import '../../../../../test/dom';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { unzipSync } from 'fflate';
import { createElement } from 'react';
import { StudioRenderPanel } from './studio.render.panel';
import type { StudioRender } from './use.studio';

const mockShowToast = jest.fn();
const mockRender = jest.fn();

jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));

jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => jest.fn(),
}));

jest.mock('@gitroom/react/helpers/variable.context', () => ({
  useVariables: () => ({
    frontEndUrl: 'https://example.test/postdelegate',
    cloudflareUrl: 'https://media.example.test/workspace/processed/',
  }),
}));

jest.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: mockShowToast }),
}));

jest.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({}),
}));

jest.mock('@gitroom/frontend/components/layout/set.timezone', () => ({}));

jest.mock('@gitroom/frontend/components/new-launch/add.edit.modal', () => ({
  AddEditModal: () => null,
}));

jest.mock(
  '@gitroom/frontend/components/launches/helpers/use.integration.list',
  () => ({
    useIntegrationList: () => ({}),
  })
);

jest.mock('@gitroom/frontend/components/studio/use.studio', () => ({
  FINAL_RENDER_STATUSES: ['completed', 'failed', 'cancelled'],
  useStudioRender: () => ({ data: mockRender() }),
  useStudioUsage: () => ({ mutate: jest.fn() }),
}));

const first = new Uint8Array([255, 216, 1, 255, 217]);
const second = new Uint8Array([255, 216, 2, 255, 217]);
const images = [
  {
    id: 'one',
    path: 'https://media.example.test/workspace/processed/Ee36X02nA1.jpg',
  },
  {
    id: 'two',
    path: 'https://media.example.test/workspace/processed/Ee36X02nA2.jpg',
  },
];

function renderPanel(
  status: StudioRender['status'] = 'completed',
  renderedImages: StudioRender['images'] = images
) {
  mockRender.mockReturnValue({
    id: 'render',
    projectId: 'project',
    status,
    progress: status === 'completed' ? 100 : 0,
    path: images[0].path,
    images: renderedImages,
  });

  render(
    createElement(StudioRenderPanel, {
      projectId: 'project',
      tooLong: false,
      save: async () => true,
      onRendered: jest.fn(),
      output: 'images',
    })
  );
}

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
  mockShowToast.mockClear();
});

describe('Studio slide downloads', () => {
  it('puts the completed actions before the ordered slide preview', () => {
    renderPanel();
    const composer = screen.getByRole('button', { name: 'Open in composer' });
    const download = screen.getByRole('button', { name: 'Download all slides' });
    const preview = screen.getByRole('list', { name: 'Rendered slides' });

    expect(composer.compareDocumentPosition(download)).toBe(
      window.Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(download.compareDocumentPosition(preview)).toBe(
      window.Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(
      screen.getAllByRole('img').map((image) => image.getAttribute('src'))
    ).toEqual(images.map(({ path }) => path));
  });

  it('bundles JPEGs in the render order when responses arrive out of order', async () => {
    let finishFirst!: (response: Response) => void;
    const pendingFirst = new Promise<Response>((resolve) => {
      finishFirst = resolve;
    });
    const fetchImages = jest
      .spyOn(globalThis, 'fetch')
      .mockReturnValueOnce(pendingFirst)
      .mockResolvedValueOnce(new Response(second));
    const makeBlobUrl = jest
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:studio-slides');
    const download = jest
      .spyOn(window.HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.download).toBe('carousel-slides.zip');
      });

    renderPanel();
    fireEvent.click(
      screen.getByRole('button', { name: 'Download all slides' })
    );
    expect(
      (
        screen.getByRole('button', {
          name: 'Downloading…',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(download).not.toHaveBeenCalled();

    finishFirst(new Response(first));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(fetchImages.mock.calls.map(([path]) => path)).toEqual(
      images.map(({ path }) => path)
    );
    expect(
      fetchImages.mock.calls.every(
        ([, init]) =>
          init?.credentials === 'same-origin' && init.redirect === 'error'
      )
    ).toBe(true);

    const archive = makeBlobUrl.mock.calls[0][0];
    expect(archive.type).toBe('application/zip');
    const files = unzipSync(new Uint8Array(await archive.arrayBuffer()));
    expect(Object.keys(files)).toEqual(['slide-01.jpg', 'slide-02.jpg']);
    expect(Array.from(files['slide-01.jpg'])).toEqual(Array.from(first));
    expect(Array.from(files['slide-02.jpg'])).toEqual(Array.from(second));
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it.each([
    ['a missing image', () => new Response('', { status: 404 })],
    ['an HTML response', () => new Response('<html>Sign in</html>')],
  ])(
    'recovers from %s and lets the user retry the complete download',
    async (_description, failResponse) => {
      const fetchImages = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(failResponse())
        .mockResolvedValueOnce(new Response(second));
      const makeBlobUrl = jest
        .spyOn(URL, 'createObjectURL')
        .mockReturnValue('blob:studio-slides');
      const download = jest
        .spyOn(window.HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => {});

      renderPanel();
      fireEvent.click(
        screen.getByRole('button', { name: 'Download all slides' })
      );

      await waitFor(() =>
        expect(mockShowToast).toHaveBeenCalledWith(
          'Could not download the slides. Try again.',
          'warning'
        )
      );
      expect(fetchImages.mock.calls[0][1]?.signal?.aborted).toBe(true);
      expect(makeBlobUrl).not.toHaveBeenCalled();
      expect(download).not.toHaveBeenCalled();

      fetchImages
        .mockResolvedValueOnce(new Response(first))
        .mockResolvedValueOnce(new Response(second));
      fireEvent.click(
        screen.getByRole('button', { name: 'Download all slides' })
      );
      await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
      expect(fetchImages).toHaveBeenCalledTimes(4);
    }
  );

  it('accepts local renders under a configured application path', async () => {
    const path = '/postdelegate/uploads/2026/11/30/a0bc.jpg';
    const fetchImages = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(first));
    jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:studio-slides');
    const download = jest
      .spyOn(window.HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    renderPanel('completed', [{ id: 'local', path }]);
    fireEvent.click(
      screen.getByRole('button', { name: 'Download all slides' })
    );
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(fetchImages).toHaveBeenCalledWith('https://example.test' + path, {
      credentials: 'same-origin',
      redirect: 'error',
      signal: expect.any(AbortSignal),
    });
  });

  it.each([
    'https://unexpected.example.test/workspace/processed/Ee36X02nA1.jpg',
    'https://media.example.test/workspace/processed-elsewhere/Ee36X02nA1.jpg',
    'https://example.test/postdelegate/api/account/Ee36X02nA1.jpg',
  ])(
    'checks every slide before starting any fetch when a URL is outside app uploads: %s',
    async (path) => {
      const fetchImages = jest
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(new Error('Unexpected slide fetch'));

      renderPanel('completed', [images[0], { id: 'misrouted', path }]);
      fireEvent.click(
        screen.getByRole('button', { name: 'Download all slides' })
      );
      await waitFor(() =>
        expect(mockShowToast).toHaveBeenCalledWith(
          'Could not download the slides. Try again.',
          'warning'
        )
      );
      expect(fetchImages).not.toHaveBeenCalled();
    }
  );

  it('offers the download only when the render has completed with images', () => {
    renderPanel('rendering');
    expect(
      screen.queryByRole('button', { name: 'Download all slides' })
    ).toBeNull();

    cleanup();
    renderPanel('completed', null);
    expect(
      screen.queryByRole('button', { name: 'Download all slides' })
    ).toBeNull();
  });
});
