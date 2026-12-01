'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useUppyUploader } from '@gitroom/frontend/components/media/new.uploader';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { CAROUSEL_COLOR } from '@gitroom/nestjs-libraries/dtos/studio/carousel.limits';
import { Button } from '@gitroom/react/form/button';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  clearSlideshowDraft,
  readSlideshowDraft,
  type SlideshowMakerDraft,
} from './local-draft';

const MAKER = '/tools/tiktok-slideshow-maker';
const ACCESS = '/studio/import-slideshow/access';
const IMPORT = '/studio/import-slideshow';

function useSlideshowImportAccess(workspaceId?: string) {
  const fetch = useFetch();
  return useSWR<{ allowed: boolean }>(
    workspaceId ? [ACCESS, workspaceId] : null,
    async () => {
      const response = await fetch(ACCESS);
      if (!response.ok) {
        throw new Error('Could not check Studio access');
      }
      return response.json();
    },
    { shouldRetryOnError: false }
  );
}

function useSlideshowPhotoUpload(workspaceId: string) {
  const pending = useRef<{
    resolve: (id: string) => void;
    reject: (error: Error) => void;
  }>(null);
  const fail = useCallback(() => {
    pending.current?.reject(new Error('Photo upload failed'));
    pending.current = null;
  }, []);
  const uppy = useUppyUploader({
    autoProceed: false,
    allowedFileTypes: 'image/jpeg,image/png,image/webp',
    workspaceId,
    onStart: () => {},
    onEnd: () => {},
    onUploadFailure: fail,
    onUploadSuccess: (files: { id?: string }[]) => {
      const id = files[0]?.id;
      if (!id) {
        fail();
        return;
      }
      pending.current?.resolve(id);
      pending.current = null;
    },
  });

  useEffect(() => {
    return () => {
      fail();
      uppy.cancelAll();
    };
  }, [fail, uppy]);

  return async (
    photo: NonNullable<SlideshowMakerDraft['slides'][number]['photo']>
  ) => {
    const media = new Promise<string>((resolve, reject) => {
      pending.current = { resolve, reject };
    });
    try {
      uppy.addFile({
        name: photo.name,
        type: photo.blob.type,
        data: photo.blob,
      });
    } catch {
      fail();
      return media;
    }

    try {
      const [id] = await Promise.all([media, uppy.upload()]);
      return id;
    } catch (error) {
      fail();
      uppy.cancelAll();
      throw error;
    }
  };
}

function PaidSlideshowImport({
  draft,
  workspaceId,
}: {
  draft: SlideshowMakerDraft;
  workspaceId: string;
}) {
  const t = useT();
  const fetch = useFetch();
  const router = useRouter();
  const access = useSlideshowImportAccess(workspaceId);
  const uploadPhoto = useSlideshowPhotoUpload(workspaceId);
  const uploaded = useRef(new Map<string, string>());
  const busy = useRef(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [problem, setProblem] = useState<'access' | 'workspace' | 'import'>();
  const photos = draft.slides.filter((slide) => slide.photo).length;
  const checkingAccess =
    access.isLoading || (access.isValidating && !access.data?.allowed);

  const importDraft = async () => {
    if (busy.current || !access.data?.allowed) return;
    busy.current = true;
    setImporting(true);
    setProblem(undefined);
    try {
      const slides = [];
      for (const slide of draft.slides) {
        let mediaId = uploaded.current.get(slide.id);
        if (slide.photo && !mediaId) {
          mediaId = await uploadPhoto(slide.photo);
          uploaded.current.set(slide.id, mediaId);
          setProgress(uploaded.current.size);
        }
        slides.push({
          text: slide.text,
          background: mediaId ? { mediaId } : { color: CAROUSEL_COLOR },
        });
      }
      const response = await fetch(IMPORT, {
        method: 'POST',
        body: JSON.stringify({
          draftId: draft.id,
          name: draft.name,
          expectedWorkspaceId: workspaceId,
          spec: {
            shape: 'story',
            blueprint: draft.blueprint,
            count: draft.slides.length,
            look: draft.blueprint === 'checklist' ? 'background' : 'classic',
            style: 'tiktok',
            position: draft.blueprint === 'story' ? 'top' : 'center',
            slides,
          },
        }),
      });
      if (response.status === 403) {
        setProblem('access');
        void access.mutate();
        return;
      }
      if (response.status === 409) {
        setProblem('workspace');
        return;
      }
      if (!response.ok) throw new Error('Slideshow import failed');
      const { id } = await response.json();
      if (typeof id !== 'string' || !id)
        throw new Error('Missing Studio project');
      await clearSlideshowDraft(draft.id).catch(() => undefined);
      router.replace('/studio?project=' + encodeURIComponent(id));
    } catch {
      setProblem('import');
    } finally {
      busy.current = false;
      setImporting(false);
    }
  };

  return (
    <>
      <p className="break-words rounded-xl border border-newTableBorder px-4 py-3">
        <strong>{draft.name}</strong>
        <span className="mt-1 block text-sm text-textItemBlur">
          {t('slideshow_import_slide_count', '{{count}} slides', {
            count: draft.slides.length,
          })}
        </span>
      </p>
      {checkingAccess && (
        <p role="status" className="text-sm text-textItemBlur">
          {t('slideshow_import_check_access', 'Checking your plan…')}
        </p>
      )}
      {access.error && (
        <div className="space-y-2">
          <p role="alert">
            {t('slideshow_import_plan_error', 'We couldn’t check your plan.')}
          </p>
          <Button className="rounded-lg" onClick={() => void access.mutate()}>
            {t('try_again', 'Try again')}
          </Button>
        </div>
      )}
      {access.data?.allowed === false && !checkingAccess && !access.error && (
        <>
          <p className="text-sm leading-relaxed text-textItemBlur">
            {t(
              'slideshow_import_paid_plan',
              'An active paid plan unlocks watermark-free exports and scheduling to your TikTok inbox. Your slideshow stays in this browser while you choose a plan.'
            )}
          </p>
          <Link
            href="/billing?from=slideshow-maker"
            className="inline-flex w-fit items-center rounded-lg bg-btnCta px-5 py-2.5 font-semibold text-btnCtaText"
          >
            {t('slideshow_import_choose_plan', 'Choose a paid plan')}
          </Link>
        </>
      )}
      {access.data?.allowed && !access.error && (
        <>
          <p className="text-sm leading-relaxed text-textItemBlur">
            {t(
              'slideshow_import_copy_explanation',
              'Copy your slides and photos to this workspace. You can edit them, export a clean copy, or schedule them from Studio.'
            )}
          </p>
          <Button
            className="w-fit rounded-lg"
            loading={importing}
            disabled={importing}
            onClick={importDraft}
          >
            {t('slideshow_import_open_in_studio', 'Import into Studio')}
          </Button>
          {importing && photos > 0 && (
            <p role="status" className="text-sm text-textItemBlur">
              {t(
                'slideshow_import_upload_progress',
                'Photos uploaded {{uploaded}} of {{total}}',
                {
                  uploaded: progress,
                  total: photos,
                }
              )}
            </p>
          )}
        </>
      )}
      {problem && (
        <p role="alert" className="text-sm leading-relaxed text-textColor">
          {problem === 'workspace'
            ? t(
                'slideshow_import_conflict',
                'This draft couldn’t be imported into the current workspace. Check your workspace and try again, or return to the maker.'
              )
            : problem === 'access'
            ? t(
                'slideshow_import_access_changed',
                'This workspace needs an active paid plan. Your draft is still here.'
              )
            : t(
                'slideshow_import_failed',
                'We couldn’t import your slideshow. The draft is still here. Try again.'
              )}
        </p>
      )}
    </>
  );
}

export function SlideshowImport() {
  const t = useT();
  const workspaceId = useUser()?.orgId;
  const [draft, setDraft] = useState<SlideshowMakerDraft>();
  const [loading, setLoading] = useState(true);
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    let mounted = true;
    void readSlideshowDraft()
      .then((saved) => {
        if (mounted) setDraft(saved);
      })
      .catch(() => {
        if (mounted) setStorageError(true);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <main className="mx-auto w-full max-w-lg p-4 sm:p-8">
      <section className="flex flex-col gap-4 rounded-2xl border border-newTableBorder bg-newBgColorInner p-5 text-textColor sm:p-8">
        <h1 className="text-2xl font-semibold">
          {t('slideshow_import_title', 'Finish your slideshow in Studio')}
        </h1>
        {loading && (
          <p role="status">
            {t('slideshow_import_reading', 'Opening your draft…')}
          </p>
        )}
        {!loading && !draft && (
          <p
            role={storageError ? 'alert' : undefined}
            className="text-sm leading-relaxed text-textItemBlur"
          >
            {storageError
              ? t(
                  'slideshow_import_storage_error',
                  'We couldn’t open browser storage. Return to the maker in the browser where you started.'
                )
              : t(
                  'slideshow_import_no_draft',
                  'Open the maker in the browser where you started to continue your draft.'
                )}
          </p>
        )}
        {draft && workspaceId && (
          <PaidSlideshowImport
            key={workspaceId + ':' + draft.id}
            draft={draft}
            workspaceId={workspaceId}
          />
        )}
        <Link
          href={MAKER}
          className="w-fit text-sm text-textItemBlur underline underline-offset-4"
        >
          {t('slideshow_import_back', 'Back to slideshow maker')}
        </Link>
      </section>
    </main>
  );
}
