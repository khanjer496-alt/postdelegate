import { FC, useCallback } from 'react';
import { Integration } from '@prisma/client';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { ChartSocial } from '@gitroom/frontend/components/analytics/chart-social';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { RecentPosts } from '@gitroom/frontend/components/platform-analytics/recent.posts';

interface AnalyticsDataItem {
  label: string;
  data: Array<{ total: number; date: string }>;
  average?: boolean;
  percentageChange?: number;
  unit?: 'seconds' | 'percent';
  rangeAverage?: number;
  snapshot?: { date: string; posts?: number };
}

const TrendIndicator: FC<{ value: number; average?: boolean }> = ({
  value,
  average,
}) => {
  if (value === 0) return null;

  const isPositive = value > 0;
  const displayValue = Math.abs(value).toFixed(1);

  return (
    <div
      className={`flex items-center gap-[4px] text-[13px] font-medium ${
        isPositive ? 'text-[#32d583]' : 'text-[#f97066]'
      }`}
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        className={isPositive ? '' : 'rotate-180'}
      >
        <path
          d="M6 2.5L10 7.5H2L6 2.5Z"
          fill="currentColor"
        />
      </svg>
      <span>
        {displayValue}
        {average ? 'pp' : '%'}
      </span>
    </div>
  );
};

const AnalyticsCard: FC<{
  item: AnalyticsDataItem;
  index: number;
}> = ({ item, index }) => {
  const colorVariants = ['purple', 'green', 'blue'] as const;
  const color = colorVariants[index % colorVariants.length];

  const t = useT();
  const hasDataPoints = !item.snapshot && item.data.length > 1;
  const sum = item.data.reduce((acc, point) => acc + point.total, 0);
  const value = item.average ? item.rangeAverage ?? sum / item.data.length : sum;
  const seconds = Math.round(value);
  const total = item.unit === 'seconds'
    ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    : item.average
    ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value) + '%'
    : new Intl.NumberFormat().format(Math.round(value));

  return (
    <div className="group relative">
      <div
        className={`
          flex flex-col h-full
          bg-newTableHeader
          border border-newTableBorder
          rounded-[12px]
          overflow-hidden
          transition-all duration-200
          hover:border-[#7357ff]/50
        `}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-[16px] pt-[14px] pb-[8px]">
          <div className="flex items-center gap-[10px]">
            <div
              className={`
                w-[8px] h-[8px] rounded-full
                ${color === 'purple' ? 'bg-btnPrimary' : ''}
                ${color === 'green' ? 'bg-[#32d583]' : ''}
                ${color === 'blue' ? 'bg-[#1d9bf0]' : ''}
              `}
            />
            <span className="text-[15px] font-medium text-newTableText">
              {item.label}
            </span>
          </div>
          {Number.isFinite(item.percentageChange) && (
            <TrendIndicator value={item.percentageChange!} average={item.unit === 'percent'} />
          )}
        </div>

        {item.snapshot && (
          <p className="px-[16px] text-[13px] text-newTableText">
            {item.snapshot.posts === 1
              ? t('analytics_snapshot_video', 'Lifetime total for the latest public video as of {{date}}', { date: item.snapshot.date })
              : item.snapshot.posts
              ? t('analytics_snapshot_videos', 'Lifetime total for the latest {{posts}} public videos as of {{date}}', {
                  posts: item.snapshot.posts, date: item.snapshot.date,
                })
              : t('analytics_snapshot_account', 'Account total as of {{date}}', { date: item.snapshot.date })}
          </p>
        )}
        {/* Content */}
        {hasDataPoints ? (
          <>
            {/* Chart */}
            <div className="flex-1 px-[12px] py-[8px]">
              <div className="h-[120px] relative">
                <ChartSocial data={item.data} color={color} average={item.average} />
              </div>
            </div>

            {/* Value */}
            <div className="px-[16px] pb-[14px]">
              <div className="text-[36px] leading-[42px] font-semibold tracking-tight">
                {total}
              </div>
            </div>
          </>
        ) : (
          /* Single value display */
          <div className="flex-1 flex flex-col items-center justify-center py-[32px] px-[16px]">
            <div className="text-[48px] leading-[56px] font-semibold tracking-tight">
              {total}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const EmptyState: FC<{ onRefresh: () => void }> = ({ onRefresh }) => {
  const t = useT();

  return (
    <div className="col-span-full flex flex-col items-center justify-center py-[48px] px-[24px] bg-newTableHeader border border-newTableBorder rounded-[12px]">
      <div className="w-[48px] h-[48px] mb-[16px] rounded-full bg-[#7357ff]/10 flex items-center justify-center">
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="text-btnPrimary"
        >
          <path d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          <path d="M12 8v4l2 2" />
        </svg>
      </div>
      <p className="text-[15px] text-newTableText text-center mb-[12px]">
        {t(
          'this_channel_needs_to_be_refreshed',
          'This channel needs to be refreshed to display analytics'
        )}
      </p>
      <button
        onClick={onRefresh}
        className="inline-flex items-center gap-[6px] px-[16px] py-[8px] text-[14px] font-[600] text-btnCtaText bg-btnCta shadow-cta hover:bg-btnCtaHover rounded-[8px] transition-colors"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M23 4v6h-6M1 20v-6h6" />
          <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
        </svg>
        {t('refresh_channel', 'Refresh Channel')}
      </button>
    </div>
  );
};

const useChannelAnalytics = (id: string, days: number) => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    const response = await fetch(`/analytics/${id}?date=${days}`);
    if (!response.ok) throw new Error('Analytics unavailable');
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('Analytics unavailable');
    // Some providers send numeric strings. Missing series and missing points
    // are not measurements, but a measured zero belongs on the chart.
    return data.flatMap((item: AnalyticsDataItem) => {
      if (!item?.label || !Array.isArray(item.data)) return [];
      const points = item.data.flatMap((point) => {
        if (point?.total == null || !String(point.total).trim()) return [];
        const total = Number(point.total);
        return Number.isFinite(total) ? [{ date: point.date, total }] : [];
      });
      return points.length ? [{ ...item, data: points }] : [];
    });
  }, [fetch, id, days]);

  return useSWR(`/analytics-${id}-${days}`, load, {
    shouldRetryOnError: false,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
    revalidateOnMount: true,
  });
};

export const RenderAnalytics: FC<{
  // recentPosts: the provider can list its recent posts (from /integrations/list)
  integration: Integration & { recentPosts?: boolean };
  date: number;
}> = (props) => {
  const { integration, date } = props;
  const fetch = useFetch();
  const { data: items, error, isLoading } = useChannelAnalytics(integration.id, date);

  const refreshChannel = useCallback(
    (
        integrationData: Integration & {
          identifier: string;
        }
      ) =>
      async () => {
        const { url } = await (
          await fetch(
            `/integrations/social/${integrationData.identifier}?refresh=${integrationData.internalId}`,
            {
              method: 'GET',
            }
          )
        ).json();
        window.location.href = url;
      },
    []
  );

  const t = useT();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-[48px]">
        <LoadingComponent />
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="py-[24px] text-newTableText">
        {t(
          'analytics_temporarily_unavailable',
          'Analytics are temporarily unavailable. Try again later.'
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[16px]">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-[16px]">
        {items?.length === 0 && (
          integration.refreshNeeded ? (
            <EmptyState onRefresh={refreshChannel(integration as any)} />
          ) : (
            <p role="status" className="col-span-full py-[24px] text-center text-newTableText">
              {t('analytics_no_measurements', 'No measurements for the last {{days}} days.', { days: date })}
            </p>
          )
        )}
        {items?.map((item: AnalyticsDataItem, index: number) => (
          <AnalyticsCard
            key={`analytics-${index}`}
            item={item}
            index={index}
          />
        ))}
      </div>
      {/* loaded after the totals: their request refreshes an expired token,
          the recent posts request is read-only */}
      {!!integration.recentPosts && (
        <RecentPosts integrationId={integration.id} />
      )}
    </div>
  );
};
