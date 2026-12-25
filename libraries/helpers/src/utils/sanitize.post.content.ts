import DOMPurify from 'isomorphic-dompurify';
import { defaultTreeAdapter, parse, parseFragment } from 'parse5';

const ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'u',
  'a',
  'ul',
  'li',
  'h1',
  'h2',
  'h3',
  'span',
  'img',
];

const ALLOWED_ATTR = [
  'dir',
  'href',
  'target',
  'rel',
  'class',
  'data-mention-id',
  'data-mention-label',
  'src',
  'alt',
];

// <img> keeps data: URIs whatever ALLOWED_URI_REGEXP says, so a picture
// that doesn't point to a real file is dropped
DOMPurify.addHook('uponSanitizeElement', (node, data) => {
  if (
    data.tagName === 'img' &&
    !/^https?:\/\//i.test((node as Element).getAttribute('src') || '')
  ) {
    node.parentNode?.removeChild(node);
  }
});

// Browsers stop nesting at 512 levels, jsdom doesn't and slows down with each
// one. This is the parser jsdom uses, set up the same way, so it meets the same
// elements and gives up at the first one that is too deep.
export const isNestedTooDeep = (html: string, levels = 512) => {
  try {
    parse(html, {
      scriptingEnabled: false,
      treeAdapter: {
        ...defaultTreeAdapter,
        appendChild: (parent: any, node: any) => {
          let level = 0;
          for (let up = parent; up; up = up.parentNode) {
            level++;
          }
          if (level > levels) {
            throw new Error('The HTML is nested too deep');
          }
          defaultTreeAdapter.appendChild(parent, node);
        },
        // the content of a <template> has no parent, which would start over at 0
        setTemplateContent: (template: any, content: any) => {
          content.parentNode = template;
          defaultTreeAdapter.setTemplateContent(template, content);
        },
      },
    });
    return false;
  } catch (err) {
    return true;
  }
};

export const sanitizePostContent = (value: unknown): string => {
  if (typeof value !== 'string' || !value) {
    return '';
  }

  // a block tag the editor doesn't know would be dropped with its text kept,
  // gluing its line to the next one
  const paragraphs = value.replace(
    /<(\/?)(div|section|article|blockquote|pre|h[4-6])\b[^<>]*>/gi,
    '<$1p>'
  );

  // the editor writes a handful of levels, of a post that goes far beyond them
  // only the text, paragraphs and line breaks are kept
  const content = isNestedTooDeep(paragraphs, 100)
    ? paragraphs.replace(/<(?:(\/?p|br)\b)?[^<>]*>?/gi, (_, tag) =>
        tag ? `<${tag}>` : ''
      )
    : paragraphs;

  return DOMPurify.sanitize(content, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|\/|#)/i,
  });
};

// The plain text a reviewer sees for a post item: the text nodes of the
// sanitised HTML, in order, entities decoded. This is what anchor offsets
// index into on both the frontend (element.textContent) and the backend.
export const postContentPlainText = (value: unknown): string => {
  const walk = (nodes: any[]): string =>
    nodes
      .map((node) =>
        node.nodeName === '#text' ? node.value : walk(node.childNodes || [])
      )
      .join('');

  return walk(parseFragment(sanitizePostContent(value)).childNodes as any[]);
};
