import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { StudioTemplateManager } from '@gitroom/nestjs-libraries/studio/studio.manager';
import { CarouselTemplate } from '@gitroom/nestjs-libraries/studio/templates/carousel.template';
import { StudioPlanContext } from '@gitroom/nestjs-libraries/studio/studio.interface';
import {
  CAROUSEL_BLUEPRINTS,
  carouselBlueprints,
  carouselBlueprintGroups,
  carouselLooks,
  carouselReadable,
} from '@gitroom/nestjs-libraries/dtos/studio/carousel.dto';
import { studioTextStyles } from '@gitroom/nestjs-libraries/dtos/studio/studio.clip.dto';

const PICTURE = '3f1c2a9e-8b4d-4f6a-9c2e-1a2b3c4d5e6f';

const spec = {
  shape: 'portrait',
  look: 'box',
  boxColor: '#FFD400',
  footer: '@runclub',
  brief: 'Five mistakes new runners make',
  slides: [
    {
      text: 'Stop running {this} way\nright now',
      background: { color: '#123456' },
    },
    {
      text: 'Too fast, too soon',
      background: {
        mediaId: PICTURE,
        path: 'https://cdn/x.jpg',
        focus: { x: 0.2, y: 0.5 },
      },
    },
    { text: 'Rest days matter', background: { ai: true } },
  ],
} as any;

const context: StudioPlanContext = {
  inputs: [{ file: 'picture-0.jpg', hasAudio: false, image: true }],
  fontsDir: '/usr/share/fonts/truetype/postdelegate-studio',
  ai: [{ file: 'ai-0.jpg' }],
};

const manager = () => {
  const template = new CarouselTemplate();
  return new StudioTemplateManager({
    get: () => template,
  } as any);
};

describe('Carousel template', () => {
  const template = new CarouselTemplate();

  it('is registered as a template whose output is pictures, on the AI key', () => {
    const registered = manager()
      .getAllTemplates()
      .find((p) => p.identifier === 'carousel');
    expect(registered).toMatchObject({ output: 'images', ai: true });
  });

  it('validates a spec, and names the slide that is wrong', async () => {
    await expect(
      manager().validateSpec('carousel', spec, false)
    ).resolves.toBeTruthy();

    await expect(
      manager().validateSpec(
        'carousel',
        { slides: [{ text: 'one', background: {} }] },
        false
      )
    ).rejects.toThrow(BadRequestException);

    const error = await manager()
      .validateSpec(
        'carousel',
        {
          slides: [
            { text: 'one', background: {} },
            { text: 'x'.repeat(221), background: {} },
          ],
        },
        false
      )
      .catch((err) => err);
    expect(error.getResponse().message).toEqual([
      'Slide 2: The text of a slide is 220 characters at most',
    ]);
  });

  it('reads only the picked pictures, and asks the AI only for the others', () => {
    expect(template.mediaIds(spec)).toEqual([PICTURE]);
    const assets = template.aiAssets(spec);
    expect(assets).toHaveLength(1);
    expect(assets[0]).toMatchObject({ kind: 'image' });
    expect((assets[0] as any).prompt).toContain('Rest days matter');
    expect((assets[0] as any).prompt).toContain('No text');
    expect((assets[0] as any).prompt).toContain('slide 3 of');
    // a picked picture wins over the AI switch
    expect(
      template.aiAssets({
        ...spec,
        slides: [{ text: 'a', background: { mediaId: PICTURE, ai: true } }],
      })
    ).toEqual([]);
  });

  it('makes 4 AI pictures at most', () => {
    const ai = (count: number) => ({
      slides: Array.from({ length: count }, () => ({
        text: 'Same',
        background: { ai: true },
      })),
    });
    expect(template.check(ai(4) as any)).toBeUndefined();
    expect(template.check(ai(5) as any)).toContain('4 AI pictures at most');
    // two slides of the same text get pictures of their own
    const prompts = template.aiAssets(ai(2) as any).map((p: any) => p.prompt);
    expect(new Set(prompts).size).toBe(2);
  });

  it('plans one JPEG per slide in a single run', () => {
    const plan = template.plan(spec, context);

    expect(plan.images).toEqual(['[c0]', '[c1]', '[c2]']);
    expect(plan.maps).toEqual([]);
    expect(plan.inputs[0]).toEqual([
      '-f',
      'lavfi',
      '-i',
      'color=c=0x123456:s=1080x1350:r=1:d=1',
    ]);
    expect(plan.inputs[1]).toContain('picture-0.jpg');
    expect(plan.inputs[2]).toContain('ai-0.jpg');

    const filters = plan.filterComplex.split(';');
    expect(filters).toHaveLength(3);
    expect(filters[0]).toBe(
      '[0:v]setsar=1,ass=filename=slide-1.ass:fontsdir=/usr/share/fonts/truetype/postdelegate-studio,format=yuvj420p[c0]'
    );
    expect(filters[1]).toContain(
      'scale=1080:1350:force_original_aspect_ratio=increase,crop=1080:1350:x=(iw-1080)*0.2'
    );
    expect(filters[1]).toContain('drawbox');
    expect(filters[2]).toMatch(/^\[2:v\].*\[c2\]$/);
    expect(plan.files.map((p) => p.name)).toEqual([
      'slide-1.ass',
      'slide-2.ass',
      'slide-3.ass',
    ]);
  });

  it('draws the text in a box of its colour, new lines kept, on the slide canvas', () => {
    const ass = template.slideAss(spec, spec.slides[0]);
    expect(ass).toContain('PlayResX: 1080');
    expect(ass).toContain('PlayResY: 1350');
    // BorderStyle 3 is the box, drawn in the outline colour (blue-green-red)
    expect(ass).toMatch(
      /Style: Slide,[^\n]*,&H0000D4FF&,&H80000000&,0,0,0,0,100,100,0,0,3,22,0,5,80,80,120,1/
    );
    expect(ass).toContain(
      'Dialogue: 0,0:00:00.00,0:00:10.00,Slide,,0,0,0,,Stop running \\{this\\} way\\Nright now'
    );
    expect(ass).toContain('Footer,,0,0,0,,@runclub');
  });

  it('keeps the old look when nothing is picked', () => {
    const ass = template.slideAss(
      { slides: [] } as any,
      { text: 'Hi', background: {} } as any
    );
    expect(ass).toMatch(/Style: Slide,[^\n]*,0,0,1,5,0,5,80,80,120,1/);
    expect(ass).not.toContain(',Footer,,');
  });

  it('writes the slides from the brief only', () => {
    expect(template.aiSlides({ slides: [] } as any)).toBeNull();
    expect(
      template.aiSlides({
        slides: [],
        brief: 'Running',
        blueprint: 'myths',
        count: 4,
        reference: 'A post',
      } as any)
    ).toEqual({
      brief: 'Running',
      blueprint: 'myths',
      plan: expect.stringContaining('"Myth vs fact"'),
      photos: 'Clean close-ups of the topic',
      slides: 4,
      reference: 'A post',
    });
    // an unknown blueprint of an old spec reads as tips
    expect(
      template.aiSlides({ slides: [], brief: 'Running', blueprint: 'gone' } as any)
        ?.plan
    ).toContain('"Tips"');
    expect(
      template.aiSlides({ slides: [], brief: 'Learning', blueprint: 'retrieval-ladder' })
    ).toMatchObject({
      blueprint: 'retrieval-ladder',
      plan: expect.stringContaining('Reveal the reasoning'),
    });
    expect(
      template.aiSlides({ slides: [], brief: 'Running', blueprint: 'constructor' } as any)
    ).toMatchObject({
      plan: expect.stringContaining('"Tips"'),
      photos: '',
    });
  });

  it('puts what the AI wrote on the slides, keeping their backgrounds', () => {
    const updated = template.applyAiSlides(spec, {
      hook: 'Hook',
      body: ['One', '  ', 'Two', 'Three'],
      cta: 'Follow for more',
      caption: ' Run better #running ',
    });
    expect(updated.slides.map((p) => p.text)).toEqual([
      'Hook',
      'One',
      'Two',
      'Three',
      'Follow for more',
    ]);
    expect(updated.slides[0].background).toEqual({ color: '#123456' });
    expect(updated.slides[1].background.mediaId).toBe(PICTURE);
    // a new slide takes the background of the last one there was
    expect(updated.slides[4].background).toEqual({ ai: true });
    expect(updated.caption).toBe('Run better #running');

    // ten at most, the call to action kept last
    const long = template.applyAiSlides(spec, {
      hook: 'h',
      body: Array.from({ length: 20 }, (_, i) => `b${i}`),
      cta: 'c',
      caption: '',
    }).slides;
    expect(long).toHaveLength(10);
    expect(long[0].text).toBe('h');
    expect(long[9].text).toBe('c');
  });

  describe('TikTok looks', () => {
    const tiktok = {
      shape: 'story',
      style: 'tiktok',
      look: 'classic',
      size: 'medium',
      slides: [
        {
          text: 'POV: you run\nbut hate mornings',
          subtext: 'a 5am {trick}',
          background: { color: '#123456' },
        },
        { text: 'Two', background: { color: '#123456' } },
      ],
    } as any;

    it('validates the new looks, the TikTok font and what a slide changes', async () => {
      expect(carouselLooks).toEqual(
        expect.arrayContaining(['classic', 'background', 'plain'])
      );
      expect(studioTextStyles).toContain('tiktok');
      await expect(
        manager().validateSpec(
          'carousel',
          {
            ...tiktok,
            slides: [
              {
                ...tiktok.slides[0],
                textColor: '#FFD400',
                position: 'top',
                size: 'large',
                photoQuery: 'sunrise running track',
                background: {
                  mediaId: PICTURE,
                  credit: 'Photo by Ana on Unsplash',
                },
              },
              tiktok.slides[1],
            ],
          },
          false
        )
      ).resolves.toBeTruthy();

      const error = await manager()
        .validateSpec(
          'carousel',
          {
            slides: [
              { text: 'one', subtext: 'x'.repeat(121), background: {} },
              { text: 'two', position: 'left', background: {} },
            ],
          },
          false
        )
        .catch((err) => err);
      expect(error.getResponse().message).toEqual([
        'Slide 1: The small line of a slide is 120 characters at most',
        'Slide 2: Pick where the text sits',
      ]);
    });

    it('draws TikTok Sans with a thick black stroke at the size of TikTok, the small line under it', () => {
      const ass = template.slideAss(tiktok, tiktok.slides[0]);
      expect(ass).toMatchSnapshot();
      expect(ass).toContain('PlayResY: 1920');
      // 80 px TikTok Sans, bold, an outline of a tenth of the size
      expect(ass).toMatch(
        /Style: Slide,TikTok Sans,80,&H00FFFFFF&,[^\n]*,-1,0,0,0,100,100,0,0,1,8,0,5,80,80,420,1/
      );
      expect(ass).toMatch(/Style: Subtext,TikTok Sans,40,[^\n]*,1,4,0,5,/);
      // the small line in the same event, its braces escaped
      expect(ass).toContain(
        ',Slide,,0,0,0,,POV: you run\\Nbut hate mornings\\N{\\rSubtext}a 5am \\{trick\\}'
      );
      // the footer keeps the outline of the outline looks
      expect(
        template.slideAss({ ...tiktok, footer: '@me' }, tiktok.slides[1])
      ).toMatch(/Style: Footer,Inter,34,[^\n]*,1,3,0,2,/);
    });

    it('draws the TikTok background: black text in a white box, or the colours picked', () => {
      const ass = template.slideAss(
        { ...tiktok, look: 'background' },
        tiktok.slides[1]
      );
      expect(ass).toMatchSnapshot();
      // BorderStyle 3, the box white (the outline colour), the text black
      expect(ass).toMatch(
        /Style: Slide,TikTok Sans,80,&H00000000&,&H000000FF&,&H00FFFFFF&,[^\n]*,0,0,3,18,0,5,/
      );
      expect(
        template.slideAss(
          { ...tiktok, look: 'background', boxColor: '#FF0050', textColor: '#FFFFFF' },
          tiktok.slides[1]
        )
      ).toMatch(/Style: Slide,TikTok Sans,80,&H00FFFFFF&,&H000000FF&,&H005000FF&/);
    });

    it('chooses contrasting text for a dark TikTok box and keeps explicit colors', () => {
      const dark = { ...tiktok, look: 'background' as const, boxColor: '#0C1722' };
      expect(template.slideAss(dark, tiktok.slides[1])).toMatch(
        /Style: Slide,TikTok Sans,80,&H00FFFFFF&,&H000000FF&,&H0022170C&/
      );
      expect(
        template.slideAss(dark, { ...tiktok.slides[1], textColor: '#FFD400' })
      ).toMatch(/Style: Slide,TikTok Sans,80,&H0000D4FF&/);
    });

    it('draws plain text with no outline and no shadow', () => {
      expect(
        template.slideAss({ ...tiktok, look: 'plain' }, tiktok.slides[1])
      ).toMatch(/Style: Slide,[^\n]*,0,0,1,0,0,5,/);
    });

    it('lets a slide change its colour, position and size, the others keep the carousel', () => {
      const own = template.slideAss(tiktok, {
        ...tiktok.slides[1],
        textColor: '#FFD400',
        position: 'bottom',
        size: 'large',
      });
      // 104 px, yellow (blue-green-red), at the bottom of a 9:16 slide
      expect(own).toMatch(
        /Style: Slide,TikTok Sans,104,&H0000D4FF&,[^\n]*,1,10,0,2,80,80,420,1/
      );
      expect(template.slideAss(tiktok, tiktok.slides[1])).toMatch(
        /Style: Slide,TikTok Sans,80,&H00FFFFFF&,[^\n]*,1,8,0,5,/
      );
    });

    it('keeps the AI photo search of each slide and what a slide changed', () => {
      const updated = template.applyAiSlides(
        {
          ...tiktok,
          slides: [{ ...tiktok.slides[0], position: 'top' }, tiktok.slides[1]],
        },
        {
          hook: 'Hook',
          body: ['One', ' ', 'Two'],
          cta: 'Follow',
          caption: 'c',
          photos: ['sunrise run', 'shoes', 'empty', 'track', 'finish line'],
        }
      );
      expect(updated.slides.map((p) => [p.text, p.photoQuery])).toEqual([
        ['Hook', 'sunrise run'],
        ['One', 'shoes'],
        ['Two', 'track'],
        ['Follow', 'finish line'],
      ]);
      // the small line and position of the first slide stay with it
      expect(updated.slides[0]).toMatchObject({
        position: 'top',
        subtext: 'a 5am {trick}',
      });
      // without photo searches none is added
      expect(
        template
          .applyAiSlides(tiktok, { hook: 'h', body: [], cta: 'c', caption: '' })
          .slides.map((p) => p.photoQuery)
      ).toEqual([undefined, undefined]);
    });
  });

  describe('blueprints', () => {
    it('groups the expanded catalog without changing the original blueprint IDs or order', () => {
      expect(carouselBlueprints.length).toBeGreaterThanOrEqual(100);
      expect(carouselBlueprints.slice(0, 20)).toEqual([
        'tips',
        'problem-solution',
        'myths',
        'story',
        'how-to',
        'pov',
        'dont-gatekeep',
        'i-tried',
        'stopped-doing',
        'checklist',
        'before-after',
        'how-i',
        'day-in-my-life',
        'flags',
        'unpopular-opinion',
        'rate-my',
        'starter-pack',
        'cant-live-without',
        'wish-i-knew',
        'mistakes',
      ]);
      expect(carouselBlueprintGroups.flatMap(({ blueprints }) => blueprints)).toEqual(carouselBlueprints);
      expect(carouselBlueprintGroups.length).toBeGreaterThan(1);
      const expanded = carouselBlueprints.slice(20);
      expect(new Set(expanded.map((id) => CAROUSEL_BLUEPRINTS[id].slides.join(' '))).size).toBe(expanded.length);
      expect(new Set(carouselBlueprints.map((id) => CAROUSEL_BLUEPRINTS[id].name)).size).toBe(carouselBlueprints.length);
      expect(Object.keys(CAROUSEL_BLUEPRINTS).sort()).toEqual(
        [...carouselBlueprints].sort()
      );
      for (const id of carouselBlueprints) {
        const guide = CAROUSEL_BLUEPRINTS[id];
        expect(guide.name).toEqual(expect.any(String));
        expect(guide.hook.length).toBeGreaterThan(5);
        expect(guide.slides.length).toBeGreaterThanOrEqual(3);
        expect(guide.slides[0]).toBe('The hook');
        expect(guide.cta).toEqual(expect.any(String));
        expect(guide.photos).toEqual(expect.any(String));
        expect(guide.count).toBeGreaterThanOrEqual(2);
        expect(guide.count).toBeLessThanOrEqual(10);
        expect(carouselLooks).toContain(guide.look.look);
        expect(studioTextStyles).toContain(guide.look.style);
      }
    });
  });

  describe('free text', () => {
    const free = {
      shape: 'story',
      style: 'tiktok',
      look: 'classic',
      slides: [
        {
          text: 'Hook',
          x: 30,
          y: 25,
          fontSize: 130,
          blocks: [
            { text: 'step 1', y: 70, style: 'handwriting', textColor: '#FFD400' },
            { text: 'note', position: 'bottom', fontSize: 40 },
          ],
          background: { color: '#111111' },
        },
        { text: 'two', background: { color: '#111111' } },
      ],
    } as any;

    it('validates free places, free sizes, 3 blocks at most and the new fonts', async () => {
      await expect(
        manager().validateSpec('carousel', { ...free, readable: true }, false)
      ).resolves.toBeTruthy();
      const error = await manager()
        .validateSpec(
          'carousel',
          {
            slides: [
              { text: 'one', y: 120, fontSize: 500, background: {} },
              {
                text: 'two',
                blocks: [{ text: 'a' }, { text: 'b' }, { text: 'c' }],
                background: {},
              },
            ],
          },
          false
        )
        .catch((err) => err);
      expect(error.getResponse().message).toEqual(
        expect.arrayContaining([
          'Slide 1: Drag the text back onto the slide',
          'Slide 1: Pick a text size from 24 to 200',
          'Slide 2: A slide has 3 text blocks at most',
        ])
      );
    });

    it('places a free block on its point, each block in its own style', () => {
      const ass = template.slideAss(free, free.slides[0]);
      expect(ass).toMatch(/Style: Slide,TikTok Sans,130,/);
      // 30% of 1080, 25% of 1920
      expect(ass).toContain('Slide,,0,0,0,,{\\an5\\pos(324,480)}Hook');
      expect(ass).toMatch(/Style: Block2,Kalam,72,&H0000D4FF&/);
      expect(ass).toContain('Block2,,0,0,0,,{\\an5\\pos(540,1344)}step 1');
      // a block left in a row keeps the row and the margin of the shape
      expect(ass).toMatch(/Style: Block3,TikTok Sans,40,[^\n]*,2,80,80,420,1/);
      expect(ass).toContain('Block3,,0,0,0,,note');
    });

    it('keeps a slide of one text as it was', () => {
      const ass = template.slideAss(free, free.slides[1]);
      expect(ass).not.toContain('Block');
      expect(ass).not.toContain('\\pos');
    });
  });

  describe('auto-readability', () => {
    it('darkens a bright picture just enough and turns the text white', () => {
      const result = carouselReadable({
        look: 'plain',
        bands: Array(10).fill(0.95),
        blocks: [{ at: 0.5, textColor: '#FFFFFF' }],
        dim: 0.35,
      });
      expect(result.colors).toEqual(['#FFFFFF']);
      expect(result.dim).toBeGreaterThan(0.35);
      expect(result.dim).toBeLessThanOrEqual(0.7);
    });

    it('changes nothing where the text already stands out, or in a box', () => {
      const dark = {
        bands: Array(10).fill(0.1),
        blocks: [{ at: 0.5, textColor: '#FFFFFF' }],
        dim: 0.35,
      };
      expect(carouselReadable({ look: 'plain', ...dark })).toEqual({
        dim: 0.35,
        colors: ['#FFFFFF'],
      });
      expect(
        carouselReadable({
          look: 'background',
          bands: Array(10).fill(1),
          blocks: [{ at: 0.5, textColor: '#FFFFFF' }],
          dim: 0,
        })
      ).toEqual({ dim: 0, colors: ['#FFFFFF'] });
    });

    it('reads the band under the block, and picks black or white on a colour', () => {
      // light at the top, dark below: only the top block changes
      const bands = [1, 1, 1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1];
      const result = carouselReadable({
        look: 'plain',
        bands,
        blocks: [
          { at: 0.1, textColor: '#FFFFFF' },
          { at: 0.8, textColor: '#FFFFFF' },
        ],
        dim: 0,
      });
      expect(result.dim).toBeGreaterThan(0);
      expect(
        carouselReadable({
          look: 'plain',
          color: '#FFFFFF',
          blocks: [{ at: 0.5, textColor: '#FFFFFF' }],
          dim: 0,
        }).colors
      ).toEqual(['#000000']);
    });

    it('is off unless the carousel turns it on, and darkens the render', () => {
      const bright = {
        ...context,
        inputs: [{ ...context.inputs[0], bands: Array(10).fill(1) }],
      };
      const plain = { ...spec, look: 'plain' };
      expect(template.plan(plain, bright).filterComplex).toContain(
        'black@0.35'
      );
      const readable = template.plan({ ...plain, readable: true }, bright);
      expect(readable.filterComplex).toMatch(/\[1:v\][^;]*black@0\.7:/);
      // a picture whose brightness is unknown keeps the usual darkening
      expect(readable.filterComplex).toMatch(/\[2:v\][^;]*black@0\.35:/);
      // the black text on the white colour slide stays as picked
      expect(
        template.plan(
          {
            ...plain,
            readable: true,
            textColor: '#000000',
            slides: [
              { text: 'a', background: { color: '#FFFFFF' } },
              { text: 'b', background: { color: '#FFFFFF' } },
            ],
          },
          bright
        ).files[0].content
      ).toMatch(/Style: Slide,[^,]*,\d+,&H00000000&/);
    });
  });
});
