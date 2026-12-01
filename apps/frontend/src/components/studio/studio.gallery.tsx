'use client';

import React, { FC, useId } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { StudioTemplate } from '@gitroom/frontend/components/studio/use.studio';
import { ChevronRightIcon } from '@gitroom/frontend/components/ui/icons';

// A small drawing of what each template makes, in a 9:16 phone frame. Only
// colour tokens of the app, so it follows the light and dark themes
const Bar: FC<{ className?: string }> = ({ className }) => (
  <div className={clsx('absolute h-[5px] rounded-full', className)} />
);

const Tile: FC<{ className?: string }> = ({ className }) => (
  <div className={clsx('absolute rounded-[4px] bg-newSep', className)} />
);

const ART: Record<string, FC> = {
  'hook-over-clip': () => (
    <>
      <Tile className="inset-[6px] opacity-60" />
      <Bar className="inset-x-[10px] top-[16px] bg-btnCta" />
      <Bar className="inset-x-[16px] top-[25px] bg-textItemBlur" />
    </>
  ),
  'talking-head-captions': () => (
    <>
      <div className="absolute left-1/2 -translate-x-1/2 top-[22px] w-[26px] h-[26px] rounded-full bg-newSep" />
      <div className="absolute left-1/2 -translate-x-1/2 top-[50px] w-[40px] h-[30px] rounded-t-[16px] bg-newSep" />
      <Bar className="inset-x-[10px] bottom-[20px] bg-btnCta" />
      <Bar className="inset-x-[16px] bottom-[11px] bg-textItemBlur" />
    </>
  ),
  'image-slideshow': () => (
    <>
      <Tile className="inset-[6px]" />
      <Tile className="top-[6px] bottom-[6px] left-[30px] right-[-20px] opacity-70" />
      <Bar className="inset-x-[12px] bottom-[18px] bg-textItemBlur" />
      <div className="absolute bottom-[8px] inset-x-0 flex justify-center gap-[3px]">
        {[0, 1, 2].map((dot) => (
          <span
            key={dot}
            className={clsx(
              'w-[4px] h-[4px] rounded-full',
              dot === 0 ? 'bg-btnCta' : 'bg-textItemBlur'
            )}
          />
        ))}
      </div>
    </>
  ),
  'before-after': () => (
    <>
      <Tile className="inset-x-[6px] top-[6px] h-[40px] opacity-60" />
      <Tile className="inset-x-[6px] bottom-[6px] h-[40px]" />
      <Bar className="left-[16px] right-[16px] top-[10px] bg-textItemBlur" />
      <Bar className="left-[16px] right-[16px] top-[54px] bg-btnCta" />
    </>
  ),
  'top-n-list': () => (
    <>
      <Bar className="inset-x-[10px] top-[10px] bg-textItemBlur" />
      {[0, 1, 2].map((row) => (
        <div
          key={row}
          className="absolute inset-x-[8px] flex items-center gap-[4px]"
          style={{ top: 24 + row * 22 }}
        >
          <span className="text-[9px] font-[700] text-btnCta leading-none">
            #{3 - row}
          </span>
          <span className="flex-1 h-[16px] rounded-[3px] bg-newSep" />
        </div>
      ))}
    </>
  ),
  'quote-card': () => (
    <>
      <div className="absolute top-[18px] left-[10px] text-[22px] leading-none font-[700] text-btnCta">
        “
      </div>
      <Bar className="inset-x-[10px] top-[40px] bg-textItemBlur" />
      <Bar className="left-[10px] right-[18px] top-[50px] bg-textItemBlur" />
      <Bar className="left-[10px] right-[26px] top-[60px] bg-textItemBlur" />
      <Bar className="left-[24px] right-[10px] top-[76px] bg-textItemBlur" />
    </>
  ),
  'ai-ugc': () => (
    <>
      <Tile className="inset-[6px] opacity-70" />
      <Tile className="inset-x-[12px] top-[38px] h-[42px]" />
      <Bar className="inset-x-[16px] bottom-[24px] bg-btnCta" />
      <Bar className="inset-x-[22px] bottom-[14px] bg-textItemBlur" />
    </>
  ),
  carousel: () => (
    <>
      <Tile className="top-[24px] bottom-[24px] left-[6px] right-[18px]" />
      <Tile className="top-[30px] bottom-[30px] left-[58px] right-[-14px] opacity-60" />
      <Bar className="left-[12px] right-[26px] top-[52px] bg-btnCta" />
      <Bar className="left-[16px] right-[30px] top-[62px] bg-textItemBlur" />
      <div className="absolute bottom-[12px] inset-x-0 flex justify-center gap-[3px]">
        {[0, 1, 2, 3].map((dot) => (
          <span
            key={dot}
            className={clsx(
              'w-[4px] h-[4px] rounded-full',
              dot === 0 ? 'bg-btnCta' : 'bg-textItemBlur'
            )}
          />
        ))}
      </div>
    </>
  ),
};

const Art: FC<{ identifier: string }> = ({ identifier }) => {
  const Drawing = ART[identifier];
  if (!Drawing) {
    return null;
  }
  return (
    <span
      aria-hidden="true"
      className="relative block h-[80px] w-[45px] shrink-0 overflow-hidden rounded-[7px] border border-newTableBorder bg-newBgLineColor"
    >
      <span className="absolute left-0 top-0 block h-[128px] w-[72px] origin-top-left scale-[0.625]">
        <Drawing />
      </span>
    </span>
  );
};

export const StudioTemplateGallery: FC<{
  templates: StudioTemplate[];
  onPick: (template: StudioTemplate) => void;
  creatingTemplate?: string;
}> = ({ templates, onPick, creatingTemplate }) => {
  const t = useT();
  const id = useId();
  const carousel = templates.find(
    (template) => template.identifier === 'carousel'
  );
  const ordered = carousel
    ? [carousel, ...templates.filter((template) => template !== carousel)]
    : templates;

  return (
    <ul
      aria-label={t('studio_templates', 'Templates')}
      className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-2.5"
    >
      {ordered.map((template) => {
        const titleId = `${id}-${template.identifier}-title`;
        const descriptionId = `${id}-${template.identifier}-description`;
        return (
          <li key={template.identifier} className="min-w-0 list-none">
            <button
              type="button"
              disabled={!!creatingTemplate}
              aria-labelledby={titleId}
              aria-describedby={descriptionId}
              aria-busy={creatingTemplate === template.identifier}
              onClick={() => onPick(template)}
              className={clsx(
                'flex h-full min-h-[104px] w-full items-center gap-3 rounded-[12px] border p-3 text-start motion-safe:transition-colors hover:bg-boxHover focus-visible:ring-2 focus-visible:ring-btnPrimary disabled:cursor-wait disabled:opacity-60',
                template === carousel
                  ? 'border-btnPrimary bg-newBgColor'
                  : 'border-newTableBorder'
              )}
            >
              <Art identifier={template.identifier} />
              <span className="min-w-0 flex-1">
                <span
                  id={titleId}
                  dir="auto"
                  className="block break-words text-[16px] font-semibold leading-snug"
                >
                  {template.title}
                </span>
                <span
                  id={descriptionId}
                  dir="auto"
                  className="mt-1 block break-words text-[13px] leading-snug text-textItemBlur"
                >
                  {template.description}
                </span>
                {creatingTemplate === template.identifier && (
                  <span role="status" className="mt-1 block text-[12px]">
                    {t('studio_creating_project', 'Creating project…')}
                  </span>
                )}
              </span>
              <ChevronRightIcon
                aria-hidden="true"
                size={16}
                className="shrink-0 text-textItemBlur rtl:rotate-180"
              />
            </button>
          </li>
        );
      })}
    </ul>
  );
};
