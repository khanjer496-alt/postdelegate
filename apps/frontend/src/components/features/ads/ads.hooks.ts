'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

// Data of the Ads view (PD_FF_ADS)
export interface AdsChannel {
  id: string;
  name: string;
  picture: string | null;
  identifier: string;
  // the objectives its posts can be boosted with
  objectives: ('engagement' | 'traffic' | 'awareness')[];
  // listed only so its running boosts can be paused (it needs a reconnect,
  // or nothing can boost its posts any more)
  readOnly: boolean;
  adAccount: {
    linkVersion: string | null;
    adsIntegrationId: string;
    adAccountId: string;
    name: string;
    currency: string;
    owner: string;
    beneficiary: string | null;
    payor: string | null;
  } | null;
}

export interface AdAccount {
  accountVersion: string;
  id: string;
  name: string;
  currency: string;
  minDailyBudget: number;
  active: boolean;
  // who the account, and so the bill, belongs to
  owner: string;
  // the account's EU beneficiary and payor defaults, when set
  beneficiary?: string;
  payor?: string;
  // the highest daily budget PostDelegate allows for it, when known
  maxDailyBudget: number | null;
  // the channel the ads run through, and its name
  adsIntegrationId: string;
  connection: string;
}

export interface BoostablePost {
  releaseId: string;
  updatedAt: string;
  id: string;
  content: string;
  image: string | null;
  releaseURL: string | null;
  publishDate: string;
  // the objectives this post can be boosted with
  objectives: ('engagement' | 'traffic' | 'awareness')[];
}

export type BoostStatus =
  | 'creating'
  | 'failed'
  | 'uncertain'
  | 'unknown'
  | 'completed'
  | 'active'
  | 'paused'
  | 'in_review'
  | 'rejected'
  | 'with_issues'
  | 'pending_billing'
  | 'archived';

export interface BoostRow {
  adAccountId: string;
  adsIntegrationId: string;
  version: string;
  id: string;
  postId: string;
  objective: 'engagement' | 'traffic' | 'awareness';
  currency: string;
  dailyBudget: number;
  days: number;
  maxTotal: number;
  countries: string[];
  specialAdCategories: string[];
  startTime: string;
  endTime: string;
  createdAt: string;
  status: BoostStatus;
  canPause: boolean;
  canResume: boolean;
  // left unfinished: can be stopped on the platform and discarded
  canDiscard: boolean;
  error: string | null;
  reviewFeedback: string | null;
  spend: number | null;
  impressions: number | null;
  reach: number | null;
  clicks: number | null;
}

export interface BoostsResponse {
  insightsError: string | null;
  boosts: BoostRow[];
}

// the server's message of a failed call, shown as is
export const responseError = async (response: Response) =>
  response
    .json()
    .then((json: { message?: string | string[] }) =>
      Array.isArray(json.message) ? json.message[0] : json.message
    )
    .catch(() => undefined);

const useJson = <T,>() => {
  const fetch = useFetch();
  return useCallback(
    async (path: string) => {
      const response = await fetch(path);
      if (!response.ok) {
        throw new Error((await responseError(response)) || String(response.status));
      }
      return (await response.json()) as T;
    },
    [fetch]
  );
};

export const useAdsChannels = (on = true) =>
  useSWR(on ? '/ads/channels' : null, useJson<AdsChannel[]>(), {
    revalidateOnFocus: false,
  });

export const useAdAccounts = (channel?: string) =>
  useSWR(channel ? `/ads/${channel}/accounts` : null, useJson<AdAccount[]>(), {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });

export const useBoostablePosts = (channel?: string) =>
  useSWR(channel ? `/ads/${channel}/posts` : null, useJson<BoostablePost[]>(), {
    revalidateOnFocus: false,
  });

// read again every minute: review, spend and reach change while it runs
export const useBoosts = (channel?: string) =>
  useSWR(channel ? `/ads/${channel}/boosts` : null, useJson<BoostsResponse>(), {
    refreshInterval: 60000,
  });
