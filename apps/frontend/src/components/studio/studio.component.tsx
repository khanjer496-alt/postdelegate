'use client';

import 'reflect-metadata';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { HandledResponseError } from '@gitroom/helpers/utils/custom.fetch.func';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import {
  StudioTemplate,
  useStudioProject,
  useStudioProjects,
  useStudioTemplates,
} from '@gitroom/frontend/components/studio/use.studio';
import { StudioEditor } from '@gitroom/frontend/components/studio/studio.editor';
import { StudioAiUgcEditor } from '@gitroom/frontend/components/studio/studio.ai.ugc';
import { StudioCarouselEditor } from '@gitroom/frontend/components/studio/studio.carousel';
import { StudioCarouselBatch } from '@gitroom/frontend/components/studio/studio.carousel.batch';
import { StudioFonts } from '@gitroom/frontend/components/studio/studio.preview';
import { StudioUsageNote } from '@gitroom/frontend/components/studio/studio.render.panel';
import { StudioTemplateGallery } from '@gitroom/frontend/components/studio/studio.gallery';
import {
  StudioMediaEditor,
  studioMediaTemplates,
} from '@gitroom/frontend/components/studio/studio.media.editor';
import { StudioFinishedVideos } from '@gitroom/frontend/components/studio/studio.schedule';
import {
  ChevronDownIcon,
  TrashIcon,
} from '@gitroom/frontend/components/ui/icons';

// Templates that bring an editor of their own
const studioTemplateEditors: Record<string, typeof StudioEditor> = {
  'ai-ugc': StudioAiUgcEditor,
  carousel: StudioCarouselEditor,
};

// Studio: vertical videos made from the media library, rendered on our
// servers and saved back to it, ready for the composer
export const StudioComponent = ({
  initialProjectId,
}: {
  initialProjectId?: string;
}) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const modals = useModals();
  const {
    data: templates,
    error: templatesError,
    mutate: mutateTemplates,
  } = useStudioTemplates();
  const [showApi, setShowApi] = useState(!!initialProjectId);
  const {
    data: projects,
    error: projectsError,
    mutate: mutateProjects,
  } = useStudioProjects(showApi);
  const [selected, setSelected] = useState(initialProjectId);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [creatingTemplate, setCreatingTemplate] = useState<string>();
  const openingTemplate = useRef(false);
  const projectPickerId = useId();
  const projectPickerButton = useRef<HTMLButtonElement>(null);
  const templatesHeading = useRef<HTMLHeadingElement>(null);
  const focusTemplates = useRef(false);
  const {
    data: project,
    error: projectError,
    mutate: mutateProject,
  } = useStudioProject(selected);

  useEffect(() => {
    if (!selected && focusTemplates.current) {
      focusTemplates.current = false;
      templatesHeading.current?.focus();
    }
  }, [selected]);

  const closeProjects = () => {
    if (projectsOpen) {
      setProjectsOpen(false);
      projectPickerButton.current?.focus();
    }
  };

  const openProject = (id: string) => {
    closeProjects();
    setSelected(id);
  };

  const showTemplates = () => {
    focusTemplates.current = true;
    setProjectsOpen(false);
    setSelected(undefined);
  };

  const create = useCallback(
    async (template: StudioTemplate) => {
      if (openingTemplate.current) {
        return;
      }
      openingTemplate.current = true;
      setCreatingTemplate(template.identifier);
      try {
        const response = await fetch('/studio/projects', {
          method: 'POST',
          body: JSON.stringify({
            name: `${template.title} ${dayjs().format('MMM D, HH:mm')}`,
            template: template.identifier,
          }),
        });
        if (!response.ok) {
          throw new Error('Studio project was not created');
        }
        const { id } = await response.json();
        setProjectsOpen(false);
        setSelected(id);
        void mutateProjects();
      } catch (error) {
        if (!(error instanceof HandledResponseError)) {
          toaster.show(
            t('studio_create_failed', 'Could not create the project'),
            'warning'
          );
        }
      } finally {
        openingTemplate.current = false;
        setCreatingTemplate(undefined);
      }
    },
    [fetch, mutateProjects, t, toaster]
  );

  const batchCarousels = () => {
    modals.openModal({
      id: 'studio-carousel-batch',
      title: t('studio_batch_title', 'Batch create carousels'),
      closeOnClickOutside: false,
      size: '580px',
      children: (close) => (
        <StudioCarouselBatch
          onChanged={() => void mutateProjects()}
          onOpenDraft={(id) => {
            openProject(id);
            close();
          }}
          onClose={close}
        />
      ),
    });
  };

  const remove = useCallback(
    async (id: string, name: string) => {
      if (
        !(await deleteDialog(
          t('studio_delete_confirm', 'Delete the project "{{name}}"?', {
            name,
          }),
          t('yes_delete_it', 'Yes, delete it!')
        ))
      ) {
        return;
      }
      const response = await fetch(`/studio/projects/${id}`, {
        method: 'DELETE',
      });
      if (response.ok) {
        if (selected === id) {
          setSelected(undefined);
        }
        void mutateProjects();
      }
    },
    [fetch, mutateProjects, selected, t]
  );

  const template = templates?.find((p) => p.identifier === project?.template);
  const OwnEditor = project && studioTemplateEditors[project.template];

  return (
    <div className="flex min-w-0 flex-1 gap-6 bg-newBgColorInner p-5 text-textColor mobile:flex-col mobile:gap-3 mobile:p-3 sm:mobile:p-4">
      <StudioFonts />
      <aside
        className="flex w-[220px] shrink-0 flex-col gap-3 mobile:w-full mobile:gap-2"
        aria-label={t('studio_projects', 'Projects')}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            closeProjects();
          }
        }}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="me-auto text-[15px] font-semibold mobile:hidden">
            {t('studio_projects', 'Projects')}
          </h2>
          <button
            ref={projectPickerButton}
            type="button"
            onClick={() => setProjectsOpen((open) => !open)}
            aria-expanded={projectsOpen}
            aria-controls={projectPickerId}
            className="hidden min-h-[44px] items-center gap-2 rounded-[8px] border border-newTableBorder bg-newBgColor px-3 text-[14px] font-semibold hover:bg-boxHover mobile:inline-flex"
          >
            {t('studio_projects', 'Projects')}
            <ChevronDownIcon
              aria-hidden="true"
              size={16}
              rotated={projectsOpen}
              className="motion-reduce:transition-none"
            />
          </button>
          {selected && (
            <button
              type="button"
              onClick={showTemplates}
              className="min-h-[44px] rounded-[8px] bg-btnSimple px-3 text-[14px] font-semibold hover:bg-boxHover mobile:ms-auto"
            >
              {t('studio_templates', 'Templates')}
            </button>
          )}
        </div>
        <div
          id={projectPickerId}
          className={clsx(
            'flex min-w-0 flex-col gap-2 rounded-[12px] border border-newTableBorder bg-newBgColor p-2',
            !projectsOpen && 'mobile:hidden'
          )}
        >
          {projects?.length ? (
            <ul className="flex max-h-[min(55dvh,420px)] min-w-0 flex-col gap-1 overflow-y-auto mobile:max-h-[240px]">
              {projects.map((item) => (
                <li key={item.id} className="group relative min-w-0 list-none">
                  <button
                    type="button"
                    onClick={() => openProject(item.id)}
                    aria-current={selected === item.id}
                    className={clsx(
                      'min-h-[48px] w-full rounded-[8px] py-2 ps-2 pe-[46px] text-start hover:bg-boxHover',
                      selected === item.id &&
                        'bg-boxFocused text-textItemFocused'
                    )}
                  >
                    <span
                      dir="auto"
                      className="block truncate text-[14px] font-medium"
                    >
                      {item.name}
                    </span>
                    <span className="block truncate text-[12px] text-textItemBlur">
                      {item.source === 'api' && (
                        <span className="me-1 rounded bg-newBgLineColor px-1 text-[11px] font-semibold">
                          {t('studio_project_api', 'API')}
                        </span>
                      )}
                      {templates?.find(
                        (entry) => entry.identifier === item.template
                      )?.title || item.template}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(item.id, item.name)}
                    aria-label={t(
                      'studio_delete_named_project',
                      'Delete {{name}}',
                      {
                        name: item.name,
                      }
                    )}
                    className="absolute end-0 top-1/2 flex h-[44px] w-[44px] -translate-y-1/2 items-center justify-center rounded-[8px] text-textItemBlur hover:text-red-400 motion-safe:transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:!opacity-100"
                  >
                    <TrashIcon size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : projectsError ? (
            <p role="alert" className="px-2 pt-2 text-[13px] text-textItemBlur">
              {t(
                'studio_projects_unavailable',
                'Projects could not be loaded.'
              )}{' '}
              <button
                type="button"
                onClick={() => void mutateProjects()}
                className="min-h-[44px] underline underline-offset-2"
              >
                {t('studio_retry', 'Retry')}
              </button>
            </p>
          ) : (
            <p
              role="status"
              className="px-2 py-2 text-[13px] text-textItemBlur"
            >
              {projects
                ? t('studio_no_projects', 'No projects yet.')
                : t('loading', 'Loading...')}
            </p>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={showApi}
            onClick={() => setShowApi((value) => !value)}
            className="flex min-h-[44px] items-center gap-2 border-t border-newTableBorder px-2 pt-1 text-start text-[12px] text-textItemBlur hover:text-textColor"
          >
            <span
              aria-hidden="true"
              className={clsx(
                'h-4 w-7 shrink-0 rounded-full p-0.5 transition-colors motion-reduce:transition-none',
                showApi ? 'bg-btnCta' : 'bg-newSep'
              )}
            >
              <span
                className={clsx(
                  'block h-3 w-3 rounded-full transition-transform motion-reduce:transition-none',
                  showApi
                    ? 'translate-x-3 bg-btnCtaText rtl:-translate-x-3'
                    : 'bg-textItemBlur'
                )}
              />
            </span>
            {t(
              'studio_show_api_projects',
              'Show projects made by assistants and the API'
            )}
          </button>
          <div className="px-2 pb-1">
            <StudioUsageNote />
          </div>
        </div>
      </aside>

      <div className="flex flex-1 flex-col min-w-0">
        {selected && project?.id === selected && OwnEditor ? (
          <OwnEditor
            key={project.id}
            project={project}
            template={template}
            onChanged={() => {
              mutateProjects();
              mutateProject();
            }}
          />
        ) : selected &&
          project?.id === selected &&
          studioMediaTemplates[project.template] ? (
          <StudioMediaEditor
            key={project.id}
            project={project}
            template={template}
            onChanged={() => {
              mutateProjects();
              mutateProject();
            }}
          />
        ) : selected && project?.id === selected ? (
          <StudioEditor
            key={project.id}
            project={project}
            template={template}
            onChanged={() => {
              mutateProjects();
              mutateProject();
            }}
          />
        ) : selected && projectError ? (
          <div className="flex flex-col items-start gap-[12px] rounded-[12px] p-[16px] bg-newBgLineColor">
            <p className="text-[14px]">
              {t(
                'studio_project_unavailable',
                'This Studio project is unavailable in the current workspace.'
              )}
            </p>
            <button
              type="button"
              className="text-[14px] underline"
              onClick={showTemplates}
            >
              {t('studio_back_to_studio', 'Back to Studio')}
            </button>
          </div>
        ) : selected ? (
          <p role="status" className="text-[14px] text-textItemBlur">
            {t('loading', 'Loading...')}
          </p>
        ) : (
          <div className="mx-auto flex w-full min-w-0 max-w-[1120px] flex-col gap-6 mobile:gap-5">
            <header className="flex min-w-0 flex-wrap items-end justify-between gap-x-4 gap-y-2">
              <div className="min-w-0">
                <h1
                  ref={templatesHeading}
                  tabIndex={-1}
                  className="text-[28px] font-semibold leading-tight tracking-[-0.02em] mobile:text-[25px]"
                >
                  {t('studio_title', 'Studio')}
                </h1>
                <p className="mt-1 max-w-[52ch] text-[14px] text-textItemBlur">
                  {t(
                    'studio_templates_intro',
                    'Create carousels and vertical videos from templates.'
                  )}
                </p>
              </div>
              {templates?.some((item) => item.identifier === 'carousel') && (
                <button
                  type="button"
                  onClick={batchCarousels}
                  disabled={!!creatingTemplate}
                  className="min-h-[44px] rounded-[8px] bg-btnSimple px-3 text-start text-[14px] font-semibold hover:bg-boxHover disabled:opacity-50"
                >
                  {t('studio_batch_title', 'Batch create carousels')}
                </button>
              )}
            </header>
            {templates?.length ? (
              <StudioTemplateGallery
                templates={templates}
                onPick={create}
                creatingTemplate={creatingTemplate}
              />
            ) : templatesError ? (
              <p role="alert" className="text-[14px] text-textItemBlur">
                {t(
                  'studio_templates_unavailable',
                  'Templates could not be loaded.'
                )}{' '}
                <button
                  type="button"
                  onClick={() => void mutateTemplates()}
                  className="min-h-[44px] underline underline-offset-2"
                >
                  {t('studio_retry', 'Retry')}
                </button>
              </p>
            ) : (
              <p role="status" className="text-[14px] text-textItemBlur">
                {templates
                  ? t('studio_no_templates', 'No templates available.')
                  : t('loading', 'Loading...')}
              </p>
            )}
            <StudioFinishedVideos />
          </div>
        )}
      </div>
    </div>
  );
};
