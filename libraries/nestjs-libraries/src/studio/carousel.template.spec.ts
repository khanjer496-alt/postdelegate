import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { StudioTemplateManager } from '@gitroom/nestjs-libraries/studio/studio.manager';
import { CarouselTemplate } from '@gitroom/nestjs-libraries/studio/templates/carousel.template';
import { StudioPlanContext } from '@gitroom/nestjs-libraries/studio/studio.interface';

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
      slides: 4,
      reference: 'A post',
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
});
