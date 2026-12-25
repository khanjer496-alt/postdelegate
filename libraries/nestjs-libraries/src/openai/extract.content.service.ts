import { BadRequestException, Injectable } from '@nestjs/common';
import { JSDOM, VirtualConsole } from 'jsdom';
import {
  readResponseText,
  ssrfSafeFetch,
} from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { isNestedTooDeep } from '@gitroom/helpers/utils/sanitize.post.content';

const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_BRIEF_LENGTH = 1200;

function plainText(value: unknown) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function readApplicationMetadata(document: Document) {
  // App Store listings use their SEO descriptions for download and review
  // boilerplate. The actual product description is in SoftwareApplication.
  const scripts = document.querySelectorAll('script[type="application/ld+json"]');
  for (const script of Array.from(scripts)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(script.textContent ?? '');
    } catch {
      continue;
    }

    if (!parsed || typeof parsed !== 'object') {
      continue;
    }
    const graph = (parsed as { '@graph'?: unknown })['@graph'];
    const entries: unknown[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(graph)
      ? [parsed, ...graph]
      : [parsed];

    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') {
        continue;
      }

      const metadata = entry as {
        '@type'?: unknown;
        name?: unknown;
        description?: unknown;
      };
      const types = [metadata['@type']].flat();
      const description = plainText(metadata.description);
      if (
        description.length >= 10 &&
        (types.includes('SoftwareApplication') ||
          types.includes('MobileApplication'))
      ) {
        return { title: plainText(metadata.name), description };
      }
    }
  }

  return undefined;
}

function findDepth(element: Element) {
  let depth = 0;
  let elementer = element;
  while (elementer.parentNode) {
    depth++;
    // @ts-ignore
    elementer = elementer.parentNode;
  }
  return depth;
}

// Only the text of a page is needed, so it gets no window: scripts don't run,
// nothing it links to is loaded, frames and style sheets are not processed.
// Messages about third-party markup stay out of the application logs.
export function parsePage(page: string) {
  if (isNestedTooDeep(page)) {
    throw new Error('The page is nested too deep');
  }
  const { window } = new JSDOM('', { virtualConsole: new VirtualConsole() });
  return new window.DOMParser().parseFromString(page, 'text/html');
}

@Injectable()
export class ExtractContentService {
  async extractProductBrief(url: string): Promise<string> {
    let document: Document;
    try {
      const response = await ssrfSafeFetch(
        url,
        { headers: { Accept: 'text/html,application/xhtml+xml' } },
        { allowHttp: true, requirePublic: true, timeoutMs: 10_000 }
      );
      const contentType = response.headers
        .get('content-type')
        ?.split(';')[0]
        .trim()
        .toLowerCase();
      if (
        !response.ok ||
        (contentType !== 'text/html' && contentType !== 'application/xhtml+xml')
      ) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error('Page is not available as HTML');
      }
      document = parsePage(await readResponseText(response, MAX_PAGE_BYTES));
    } catch {
      throw new BadRequestException(
        'Could not read that page. Use a public website or App Store link.'
      );
    }

    const application = readApplicationMetadata(document);
    const heading =
      document.querySelector('main h1, [role="main"] h1, article h1') ||
      document.querySelector('h1');
    const title = (
      application?.title ||
      plainText(
        document
          .querySelector('meta[property="og:title"]')
          ?.getAttribute('content')
      ) ||
      plainText(heading?.textContent) ||
      plainText(document.title)
    ).slice(0, 200);
    const descriptions = [
      application?.description,
      ...Array.from(
        document.querySelectorAll(
          'meta[name="description"], meta[property="og:description"]'
        ),
        (tag) => plainText(tag.getAttribute('content'))
      ),
    ];
    let description = descriptions.find((text) => (text?.length ?? 0) >= 10);

    if (!description) {
      document
        .querySelectorAll(
          'script, style, noscript, template, nav, footer, h1, [hidden], [aria-hidden="true"]'
        )
        .forEach((element) => element.remove());
      const content =
        document.querySelector('main, [role="main"], article') || document.body;
      description = Array.from(content.querySelectorAll('p'))
        .slice(0, 8)
        .map((element) => plainText(element.textContent))
        .filter(Boolean)
        .join(' ');
      if (description.length < 10) {
        description = plainText(content.textContent);
      }
    }

    if (description.length < 10) {
      throw new BadRequestException(
        'This page has no readable product description. Try another page.'
      );
    }

    const brief =
      title && !description.startsWith(title)
        ? [title, description].join('\n\n')
        : description;
    return brief.slice(0, MAX_BRIEF_LENGTH).trimEnd();
  }

  async extractContent(url: string) {
    const load = await (await fetch(url)).text();
    const dom = new JSDOM(load);

    // only element that has a title
    const allTitles = Array.from(dom.window.document.querySelectorAll('*'))
      .filter((f) => {
        return (
          f.querySelector('h1') ||
          f.querySelector('h2') ||
          f.querySelector('h3') ||
          f.querySelector('h4') ||
          f.querySelector('h5') ||
          f.querySelector('h6')
        );
      })
      .reverse();

    const findTheOneWithMostTitles = allTitles.reduce(
      (all, current) => {
        const depth = findDepth(current);
        const calculate = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].reduce(
          (total, tag) => {
            if (current.querySelector(tag)) {
              return total + 1;
            }
            return total;
          },
          0
        );

        if (calculate > all.total) {
          return { total: calculate, depth, element: current };
        }

        if (depth > all.depth) {
          return { total: calculate, depth, element: current };
        }

        return all;
      },
      { total: 0, depth: 0, element: null as Element | null }
    );

    return findTheOneWithMostTitles?.element?.textContent
      ?.replace(/\n/g, ' ')
      .replace(/ {2,}/g, ' ');
    //
    // const allElements = Array.from(
    //   dom.window.document.querySelectorAll('*')
    // ).filter((f) => f.tagName !== 'SCRIPT');
    // const findIndex = allElements.findIndex((element) => {
    //   return (
    //     ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].indexOf(
    //       element.tagName.toLowerCase()
    //     ) > -1
    //   );
    // });
    //
    // if (!findIndex) {
    //   return false;
    // }
    //
    // return allElements
    //   .slice(findIndex)
    //   .map((element) => element.textContent)
    //   .filter((f) => {
    //     const trim = f?.trim();
    //     return (trim?.length || 0) > 0 && trim !== '\n';
    //   })
    //   .map((f) => f?.trim())
    //   .join('')
    //   .replace(/\n/g, ' ')
    //   .replace(/ {2,}/g, ' ');
  }
}
