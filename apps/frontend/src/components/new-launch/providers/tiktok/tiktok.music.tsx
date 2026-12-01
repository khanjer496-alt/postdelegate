'use client';

import { FC, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import { useIntegration } from '@gitroom/frontend/components/launches/helpers/use.integration';
import { useSettings } from '@gitroom/frontend/components/launches/helpers/use.values';
import { useCustomProviderFunction } from '@gitroom/frontend/components/launches/helpers/use.custom.provider.function';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import clsx from 'clsx';

interface MusicResult {
  id: string;
  title: string;
  artist: string;
  image: string;
  duration: number;
  previewUrl: string;
  commercialMusicId?: string;
}

interface TrendingVideos {
  countryCode: string;
  videos: Array<{ id: string; url: string }>;
}

function useTikTokMusicChart(
  open: boolean,
  countryCode: string,
  dateRange: string
) {
  const { integration } = useIntegration();
  const { get } = useCustomProviderFunction();
  return useSWR(
    open && integration?.id && /^[A-Z]{2}$/.test(countryCode)
      ? ['tiktok-music-chart', integration.id, countryCode, dateRange]
      : null,
    async () => {
      const tracks = await get('musicSearch', { countryCode, dateRange });
      if (!Array.isArray(tracks)) {
        throw new Error('TikTok music is unavailable');
      }
      return tracks as MusicResult[];
    },
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );
}

function useTrendingMusicVideos(
  countryCode: string,
  commercialMusicId?: string
) {
  const { integration } = useIntegration();
  const { get } = useCustomProviderFunction();
  return useSWR(
    commercialMusicId && integration?.id
      ? ['tiktok-music-videos', integration.id, countryCode, commercialMusicId]
      : null,
    async () => {
      const result: TrendingVideos = await get('trendingMusicVideos', {
        countryCode,
        commercialMusicId,
      });
      if (!Array.isArray(result?.videos)) {
        throw new Error('TikTok reference videos are unavailable');
      }
      return result.videos;
    },
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );
}

interface SelectedMusic {
  id: string;
  title?: string;
  artist?: string;
  image?: string;
  audio_volume?: number;
  video_volume?: number;
}

const formatDuration = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(
    2,
    '0'
  )}`;
};

export const TikTokMusicSelector: FC<{
  name: string;
  label: string;
  showVolumes: boolean;
  onChange: (event: {
    target: {
      value: SelectedMusic | undefined;
      name: string;
    };
  }) => void;
}> = (props) => {
  const { onChange, name, label, showVolumes } = props;
  const t = useT();
  const { getValues } = useSettings();
  const [value, setValue] = useState<SelectedMusic | undefined>();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [countryCode, setCountryCode] = useState('US');
  const [dateRange, setDateRange] = useState('7DAY');
  const [referenceTrack, setReferenceTrack] = useState<MusicResult>();
  const chart = useTikTokMusicChart(open, countryCode, dateRange);
  const reference = useTrendingMusicVideos(
    countryCode,
    open ? referenceTrack?.commercialMusicId : undefined
  );
  const [playingId, setPlayingId] = useState<string>('');
  const player = useRef<HTMLAudioElement | undefined>(undefined);

  useEffect(() => {
    const settings = getValues()[name];
    if (settings?.id) {
      setValue(settings);
    }
  }, []);

  const stopPreview = useCallback(() => {
    player.current?.pause();
    player.current = undefined;
    setPlayingId('');
  }, []);

  useEffect(() => stopPreview, []);

  const emit = useCallback(
    (newValue: SelectedMusic | undefined) => {
      setValue(newValue);
      onChange({
        target: {
          value: newValue,
          name,
        },
      });
    },
    [onChange, name]
  );

  const filteredResults = useMemo(() => {
    const results = chart.data ?? [];
    if (!query) {
      return results;
    }
    const lowerQuery = query.toLowerCase();
    return results.filter(
      (track) =>
        track.title.toLowerCase().includes(lowerQuery) ||
        track.artist.toLowerCase().includes(lowerQuery)
    );
  }, [chart.data, query]);

  const clearReference = () => {
    setReferenceTrack(undefined);
    stopPreview();
  };

  const togglePreview = useCallback(
    (track: MusicResult) => {
      if (playingId === track.id) {
        stopPreview();
        return;
      }
      stopPreview();
      if (!track.previewUrl) {
        return;
      }
      const newPlayer = new Audio(track.previewUrl);
      newPlayer.onended = () => setPlayingId('');
      // A failing preview URL rejects the play() promise - reset the playing
      // state so the row doesn't show "Stop" while nothing is playing.
      newPlayer.play().catch(() => {
        if (player.current === newPlayer) {
          player.current = undefined;
          setPlayingId('');
        }
      });
      player.current = newPlayer;
      setPlayingId(track.id);
    },
    [playingId, stopPreview]
  );

  const selectMusic = useCallback(
    (track: MusicResult) => {
      stopPreview();
      setReferenceTrack(undefined);
      setOpen(false);
      emit({
        id: track.id,
        title: track.title,
        artist: track.artist,
        image: track.image,
        audio_volume: 50,
        video_volume: 50,
      });
    },
    [emit, stopPreview]
  );

  const removeMusic = useCallback(() => {
    emit(undefined);
  }, [emit]);

  const changeVolume = useCallback(
    (key: 'audio_volume' | 'video_volume', volume: number) => {
      if (!value) {
        return;
      }
      emit({
        ...value,
        [key]: volume,
      });
    },
    [emit, value]
  );

  return (
    <div className="flex flex-col gap-[6px]">
      <div className="text-[14px]">{label}</div>
      {value?.id ? (
        <div className="flex flex-col gap-[12px] bg-newBgColorInner border-newTableBorder border rounded-[8px] p-[12px]">
          <div className="flex items-center gap-[12px]">
            {!!value.image && (
              <img
                src={value.image}
                className="w-[42px] h-[42px] rounded-[8px] object-cover"
              />
            )}
            <div className="flex-1 flex flex-col">
              <div className="text-[14px]">{value.title}</div>
              {!!value.artist && (
                <div className="text-[12px] opacity-70">{value.artist}</div>
              )}
            </div>
            <div
              className="cursor-pointer text-[14px] opacity-70 hover:opacity-100"
              onClick={removeMusic}
            >
              X
            </div>
          </div>
          {showVolumes && (
            <div className="flex gap-[18px]">
              <div className="flex-1 flex flex-col gap-[6px]">
                <div className="text-[12px]">
                  {t('tiktok_music_volume', 'Music volume')} (
                  {value.audio_volume ?? 50})
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={value.audio_volume ?? 50}
                  onChange={(e) =>
                    changeVolume('audio_volume', +e.target.value)
                  }
                />
              </div>
              <div className="flex-1 flex flex-col gap-[6px]">
                <div className="text-[12px]">
                  {t('tiktok_video_volume', 'Original video volume')} (
                  {value.video_volume ?? 50})
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={value.video_volume ?? 50}
                  onChange={(e) =>
                    changeVolume('video_volume', +e.target.value)
                  }
                />
              </div>
            </div>
          )}
        </div>
      ) : !open ? (
        <div>
          <div
            className="h-[42px] px-[16px] inline-flex items-center cursor-pointer bg-newBgColorInner border-newTableBorder border rounded-[8px] text-[14px]"
            onClick={() => setOpen(true)}
          >
            {t('tiktok_add_music', 'Add music')}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-[6px]">
          <div className="flex flex-wrap gap-2">
            <label className="flex min-w-[90px] flex-col gap-1 text-[12px]">
              {t('tiktok_trend_market', 'Market code')}
              <input
                value={countryCode}
                maxLength={2}
                placeholder="US"
                autoComplete="off"
                onChange={(event) => {
                  clearReference();
                  setCountryCode(
                    event.target.value.replace(/[^a-z]/gi, '').toUpperCase()
                  );
                }}
                className="h-9 w-[90px] rounded-[8px] border border-newTableBorder bg-newBgColorInner px-2 text-[14px] text-textColor"
              />
            </label>
            <label className="flex min-w-[120px] flex-col gap-1 text-[12px]">
              {t('tiktok_trend_period', 'Trend period')}
              <select
                value={dateRange}
                onChange={(event) => {
                  clearReference();
                  setDateRange(event.target.value);
                }}
                className="h-9 rounded-[8px] border border-newTableBorder bg-newBgColorInner px-2 text-[14px] text-textColor"
              >
                <option value="1DAY">
                  {t('tiktok_trend_last_day', 'Last day')}
                </option>
                <option value="7DAY">
                  {t('tiktok_trend_last_week', 'Last 7 days')}
                </option>
                <option value="30DAY">
                  {t('tiktok_trend_last_month', 'Last 30 days')}
                </option>
                <option value="90DAY">
                  {t('tiktok_trend_last_quarter', 'Last 90 days')}
                </option>
              </select>
            </label>
          </div>
          <div className="flex gap-[6px]">
            <div className="flex-1 h-[42px] bg-newBgColorInner border-newTableBorder border rounded-[8px] flex items-center">
              <input
                className="h-full w-full bg-transparent outline-none px-[16px] text-[14px] text-textColor placeholder-textColor"
                placeholder={t(
                  'tiktok_search_music',
                  'Filter trending tracks by name or artist'
                )}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div
              className="h-[42px] px-[16px] flex items-center cursor-pointer bg-newBgColorInner border-newTableBorder border rounded-[8px] text-[14px]"
              onClick={() => {
                clearReference();
                setOpen(false);
              }}
            >
              {t('cancel', 'Cancel')}
            </div>
          </div>
          <div className="max-h-[250px] overflow-y-auto flex flex-col bg-newBgColorInner border-newTableBorder border rounded-[8px]">
            {countryCode.length !== 2 ? (
              <div className="p-[12px] text-[14px] opacity-70">
                {t(
                  'tiktok_trend_market_help',
                  'Enter a two-letter market code, such as US, AE or SA.'
                )}
              </div>
            ) : chart.isLoading ? (
              <div className="p-[12px] text-[14px] opacity-70">
                {t('loading', 'Loading...')}
              </div>
            ) : chart.error ? (
              <div role="alert" className="p-[12px] text-[14px] opacity-70">
                {t(
                  'tiktok_trend_unavailable',
                  'TikTok music is unavailable for this connection.'
                )}
              </div>
            ) : !filteredResults.length ? (
              <div className="p-[12px] text-[14px] opacity-70">
                {t('tiktok_no_music_found', 'No music found')}
              </div>
            ) : (
              filteredResults.map((track) => (
                <div
                  key={track.id}
                  className="flex items-center gap-[12px] p-[8px] hover:bg-newTableBorder cursor-pointer"
                  onClick={() => selectMusic(track)}
                >
                  {!!track.image && (
                    <img
                      src={track.image}
                      className="w-[36px] h-[36px] rounded-[8px] object-cover"
                    />
                  )}
                  <div className="flex-1 flex flex-col">
                    <div className="text-[14px]">{track.title}</div>
                    <div className="text-[12px] opacity-70">
                      {[track.artist, track.duration ? formatDuration(track.duration) : '']
                        .filter((f) => f)
                        .join(' · ')}
                    </div>
                  </div>
                  {track.commercialMusicId && (
                    <button
                      type="button"
                      className="shrink-0 rounded px-1 text-[12px] underline"
                      aria-expanded={referenceTrack?.id === track.id}
                      onClick={(event) => {
                        event.stopPropagation();
                        setReferenceTrack(
                          referenceTrack?.id === track.id ? undefined : track
                        );
                      }}
                    >
                      {t('tiktok_track_videos', 'Reference videos')}
                    </button>
                  )}
                  {!!track.previewUrl && (
                    <div
                      className={clsx(
                        'px-[12px] text-[12px] opacity-70 hover:opacity-100',
                        playingId === track.id && 'opacity-100'
                      )}
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePreview(track);
                      }}
                    >
                      {playingId === track.id
                        ? t('stop', 'Stop')
                        : t('play', 'Play')}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
          {!!referenceTrack && (
            <div className="rounded-[8px] border border-newTableBorder p-2 text-[13px]">
              <div className="font-medium">{referenceTrack.title}</div>
              {reference.isLoading ? (
                <p>{t('loading', 'Loading...')}</p>
              ) : reference.error ? (
                <p role="alert">
                  {t(
                    'tiktok_track_videos_unavailable',
                    'TikTok did not provide videos for this track and market.'
                  )}
                </p>
              ) : !reference.data?.length ? (
                <p>{t('tiktok_track_videos_empty', 'No reference videos in this market.')}</p>
              ) : (
                <ol className="list-decimal pl-5">
                  {reference.data.map((video) => (
                    <li key={video.id}>
                      <a
                        href={video.url}
                        target="_blank"
                        rel="noreferrer"
                        className="underline"
                      >
                        {t('tiktok_open_reference_video', 'Watch on TikTok')}
                      </a>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
