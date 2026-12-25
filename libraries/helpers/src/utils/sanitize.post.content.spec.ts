import { dirname } from 'path';
import { isNestedTooDeep, sanitizePostContent } from './sanitize.post.content';

describe('sanitizePostContent', () => {
  it('keeps what the editor writes and drops the rest', () => {
    expect(
      sanitizePostContent(
        '<p>Hi <strong>all</strong> 😀</p><ul><li><p>one</p></li></ul>' +
          '<div>two</div><img src=x onerror="alert(1)"><script>alert(1)</script>'
      )
    ).toBe(
      '<p>Hi <strong>all</strong> 😀</p><ul><li><p>one</p></li></ul><p>two</p>'
    );
  });

  it('keeps far more nesting than the editor writes', () => {
    const list = `${'<ul><li>'.repeat(40)}hello${'</li></ul>'.repeat(40)}`;

    expect(sanitizePostContent(list)).toBe(list);
  });

  it('keeps the text, paragraphs and line breaks of endless nesting', () => {
    expect(
      sanitizePostContent(
        '<p class="a">one &lt;b&gt;</p><div>two<br/>three</div>' +
          '<i class="x"/>'.repeat(5000) +
          '<a href="https://example.com">four</a><p>five</p>'
      )
    ).toBe('<p>one &lt;b&gt;</p><p>two<br>three</p>four<p>five</p>');
  });
});

describe('isNestedTooDeep', () => {
  // these move elements around while they are parsed, hang them off a fragment
  // of their own, or depend on how the parser is set up
  it.each([
    '<span>',
    '<ul><li>',
    '<table><tr><td>',
    '<b><ul><i></b>',
    '<b><i><u><s><div></b>',
    '<p><search>',
    '<template>',
    '<noscript><span>',
    '<svg><foreignObject>',
  ])('tells some %s from endless ones', (tags) => {
    expect(isNestedTooDeep(tags.repeat(100))).toBe(false);
    expect(isNestedTooDeep(tags.repeat(5000))).toBe(true);
  });

  it('reads the markup with the parser jsdom uses', () => {
    const seenFrom = (user: string, library: string) =>
      require.resolve(library, { paths: [dirname(require.resolve(user))] });

    // DOMPurify could bring a jsdom of its own
    expect(seenFrom('isomorphic-dompurify', 'jsdom')).toBe(
      require.resolve('jsdom')
    );
    expect(seenFrom('jsdom', 'parse5')).toBe(require.resolve('parse5'));
  });
});
