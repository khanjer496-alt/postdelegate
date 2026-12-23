import 'reflect-metadata';
import { ThreadsProvider } from '@gitroom/nestjs-libraries/integrations/social/threads.provider';

afterEach(() => jest.restoreAllMocks());

describe('ThreadsProvider checks the links before a post is saved', () => {
  const links = (count: number) =>
    Array.from({ length: count }, (_, i) => `https://example.com/${i}`).join(
      ' '
    );
  const check = (...texts: string[]) =>
    new ThreadsProvider().checkValidity(
      texts.map(() => []),
      {},
      [],
      texts
    );

  it('accepts 5 different links and refuses 6', async () => {
    expect(await check(links(5))).toBe(true);
    expect(await check(links(6))).toMatch(/at most 5 different links/);
  });

  it('counts a repeated link once, whatever follows it', async () => {
    expect(await check(`${links(5)} ${links(5)}`)).toBe(true);
    expect(
      await check(
        `${links(5)}. Again: https://example.com/0/ (https://example.com/1).`
      )
    ).toBe(true);
  });

  it('counts links written without https', async () => {
    expect(
      await check('www.a.com www.b.com www.c.com www.d.com www.e.com www.f.com')
    ).toMatch(/at most 5 different links/);
  });

  it('checks every post of a thread on its own', async () => {
    expect(await check(links(3), `${links(5)} and more`)).toBe(true);
    expect(await check('Hello', links(6))).toMatch(/at most 5 different links/);
  });

  it('does not take an email address for a link', async () => {
    expect(
      await check('me@a.com me@b.com me@c.com me@d.com me@e.com me@f.com')
    ).toBe(true);
  });

  it('accepts posts without links or text', async () => {
    expect(await check('Hello', '')).toBe(true);
    expect(await new ThreadsProvider().checkValidity([[]], {}, [])).toBe(true);
  });
});

describe('ThreadsProvider explains why Threads refused a post', () => {
  it('names the link limit', () => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(
      new ThreadsProvider().handleErrors(
        '{"error":{"message":"Param text is invalid","error_user_title":"THREADS_API__LINK_LIMIT_EXCEEDED"}}'
      )
    ).toEqual({
      type: 'bad-body',
      value: expect.stringMatching(/at most 5 different links/),
    });
  });
});
