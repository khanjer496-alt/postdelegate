import { ExtractContentService, parsePage } from './extract.content.service';

const PUBLIC_PAGE = 'https://8.8.8.8/product';
const html = (markup: string) =>
  new Response(markup, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

describe('ExtractContentService product briefs', () => {
  const service = new ExtractContentService();
  const initialProtectionSetting = process.env.DISABLE_SSRF_PROTECTION;
  let fetchPage: jest.SpyInstance;

  beforeEach(() => {
    fetchPage = jest
      .spyOn(global, 'fetch')
      .mockRejectedValue(new Error('Unexpected outbound request'));
  });

  afterEach(() => {
    fetchPage.mockRestore();
    if (initialProtectionSetting === undefined) {
      delete process.env.DISABLE_SSRF_PROTECTION;
    } else {
      process.env.DISABLE_SSRF_PROTECTION = initialProtectionSetting;
    }
  });

  it('imports a plain, editable website description from metadata', async () => {
    fetchPage.mockResolvedValueOnce(
      html(`<title>Notes &amp; plans</title>
        <meta name="description" content="Organize tasks, notes and client projects in one place.">`)
    );

    await expect(service.extractProductBrief(PUBLIC_PAGE)).resolves.toBe(
      'Notes & plans\n\nOrganize tasks, notes and client projects in one place.'
    );
  });

  it('uses the application description before App Store SEO copy', async () => {
    fetchPage.mockResolvedValueOnce(
      html(`<meta name="description" content="Download Day Plan from the App Store.">
        <script type="application/ld+json">{"@type":"Organization","name":"Seller"}</script>
        <script type="application/ld+json">{
          "@type": "SoftwareApplication",
          "name": "Day Plan",
          "description": "Plan the day and sync tasks with your team."
        }</script>`)
    );

    await expect(service.extractProductBrief(PUBLIC_PAGE)).resolves.toBe(
      'Day Plan\n\nPlan the day and sync tasks with your team.'
    );
  });

  it('falls back to the page content without loading or including subresources', async () => {
    fetchPage.mockResolvedValueOnce(
      html(`<nav><p>Menu and account links</p></nav>
        <main><h1>Habit Board</h1>
          <p>Keep a simple <strong>daily habit log</strong> with shared reminders.</p>
          <p hidden>Hidden metadata that should not appear</p>
          <script>fetch("https://assets.example.com/script")</script>
          <img src="https://assets.example.com/product.png"></main>`)
    );

    await expect(service.extractProductBrief(PUBLIC_PAGE)).resolves.toBe(
      'Habit Board\n\nKeep a simple daily habit log with shared reminders.'
    );
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('imports readable product copy on a body-only landing page', async () => {
    fetchPage.mockResolvedValueOnce(
      html('<h1>Habit Board</h1><nav>Menu links</nav><div>Track habits with shared reminders.</div>')
    );

    await expect(service.extractProductBrief(PUBLIC_PAGE)).resolves.toBe(
      'Habit Board\n\nTrack habits with shared reminders.'
    );
  });

  it('does not open a private link, even if self-hosted SSRF protection is disabled', async () => {
    process.env.DISABLE_SSRF_PROTECTION = 'true';

    await expect(
      service.extractProductBrief('http://127.0.0.1/product')
    ).rejects.toThrow('Use a public website or App Store link');
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it('continues to block private addresses after a redirect', async () => {
    process.env.DISABLE_SSRF_PROTECTION = 'true';
    fetchPage.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { Location: 'http://192.168.0.10/product' },
      })
    );

    await expect(service.extractProductBrief(PUBLIC_PAGE)).rejects.toThrow(
      'Use a public website or App Store link'
    );
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage.mock.calls[0][1]).toEqual(
      expect.objectContaining({ dispatcher: expect.anything(), redirect: 'manual' })
    );
  });

  it('rejects non-HTML responses and responses that exceed the page limit', async () => {
    fetchPage.mockResolvedValueOnce(
      new Response('an image', { headers: { 'Content-Type': 'image/webp' } })
    );
    fetchPage.mockResolvedValueOnce(html('a'.repeat(2 * 1024 * 1024 + 1)));

    await expect(service.extractProductBrief(PUBLIC_PAGE)).rejects.toThrow(
      'Could not read that page'
    );
    await expect(service.extractProductBrief(PUBLIC_PAGE)).rejects.toThrow(
      'Could not read that page'
    );
  });

  it('rejects a page nested deeper than a browser would build it', async () => {
    fetchPage.mockResolvedValueOnce(
      html(`${'<div>'.repeat(5000)}Plan the day with your team.`)
    );

    await expect(service.extractProductBrief(PUBLIC_PAGE)).rejects.toThrow(
      'Could not read that page'
    );
  });

  it('leaves the frames and style sheets of a page alone', () => {
    const page = parsePage('<style>a { color: red }</style><iframe></iframe>');

    expect(page.defaultView).toBeNull();
    expect(page.querySelector('style').sheet).toBeNull();
    expect(page.querySelector('iframe').contentWindow).toBeNull();
  });

  it('constrains the imported brief and rejects pages with only a heading', async () => {
    fetchPage.mockResolvedValueOnce(
      html(`<meta name="description" content="${'Long description. '.repeat(150)}">`)
    );
    fetchPage.mockResolvedValueOnce(html('<main><h1>Empty product page</h1></main>'));

    await expect(service.extractProductBrief(PUBLIC_PAGE)).resolves.toHaveLength(1200);
    await expect(service.extractProductBrief(PUBLIC_PAGE)).rejects.toThrow(
      'no readable product description'
    );
  });
});
