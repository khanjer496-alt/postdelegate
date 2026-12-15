'use client';

import { FC, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { useSearchParams } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import {
  formatMinor,
  minorUnitFactor,
  toMinorUnits,
} from '@gitroom/helpers/utils/ad.budget';
import {
  buttonV2,
  CardV2,
  EmptyV2,
  inputV2,
  PageV2,
} from '@gitroom/frontend/components/features/ui/kit.v2';
import {
  AdsChannel,
  BoostablePost,
  BoostRow,
  BoostStatus,
  responseError,
  useAdAccounts,
  useAdsChannels,
  useBoostablePosts,
  useBoosts,
} from './ads.hooks';

type Objective = BoostRow['objective'];
type Category = 'housing' | 'employment' | 'financial' | 'politics';

const MAX_DAYS = 30;

const when = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const postText = (post?: BoostablePost) =>
  post ? stripHtmlValidation('normal', post.content || '', false, true).trim() : '';

// the first picture of the post, when it has one
const postImage = (post: BoostablePost) => {
  try {
    const media = JSON.parse(post.image || '[]');
    return Array.isArray(media) ? media[0]?.thumbnail || media[0]?.path : undefined;
  } catch (err) {
    return undefined;
  }
};

const parseCountries = (value: string) => [
  ...new Set(
    value
      .toUpperCase()
      .split(/[\s,;]+/)
      .filter(Boolean)
  ),
];

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random()
        .toString(36)
        .slice(2)}`;

// picking the ad account, boosting, pausing and resuming spend the
// customer's money: admins only, like the server
const useAdmin = () => {
  const user = useUser();
  return user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';
};

const statusTone: Record<BoostStatus, string> = {
  active: 'bg-[#3ddc9726] text-[#3ddc97]',
  completed: 'bg-pdSurface2 text-pdInk3',
  paused: 'bg-pdSurface2 text-newTextColor',
  in_review: 'bg-[#7357ff26] text-[#a594ff]',
  creating: 'bg-[#7357ff26] text-[#a594ff]',
  uncertain: 'bg-[#ffb02026] text-[#ffb020]',
  rejected: 'bg-[#ff5a5f26] text-[#ff5a5f]',
  failed: 'bg-[#ff5a5f26] text-[#ff5a5f]',
  with_issues: 'bg-[#ffb02026] text-[#ffb020]',
  pending_billing: 'bg-[#ffb02026] text-[#ffb020]',
  unknown: 'bg-pdSurface2 text-pdInk3',
  archived: 'bg-pdSurface2 text-pdInk3',
};

const AdAccountCard: FC<{
  channel: AdsChannel;
  onSaved: () => void;
}> = ({ channel, onSaved }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const admin = useAdmin();
  const [open, setOpen] = useState(!channel.adAccount);
  const [picked, setPicked] = useState('');
  const [consent, setConsent] = useState(false);
  const [beneficiary, setBeneficiary] = useState('');
  const [payor, setPayor] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: accounts, error, isLoading, mutate: refreshAccounts } = useAdAccounts(
    open && admin && !channel.readOnly ? channel.id : undefined
  );
  const account = accounts?.find(
    (item) => `${item.adsIntegrationId}|${item.id}` === picked
  );

  useEffect(() => {
    setOpen(!channel.adAccount);
    setPicked('');
  }, [channel.id, channel.adAccount?.adAccountId]);

  // a new pick asks again, with that account's EU defaults
  useEffect(() => {
    setConsent(false);
    setBeneficiary(account?.beneficiary || account?.connection || '');
    // the payor is whoever the ad account bills
    setPayor(account?.payor || account?.owner || '');
  }, [picked, account?.accountVersion]);

  const save = async () => {
    if (!account?.active || !consent || busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/ads/${channel.id}/account`, {
        method: 'PUT',
        body: JSON.stringify({
          accountVersion: account.accountVersion,
          adsIntegrationId: account.adsIntegrationId,
          adAccountId: account.id,
          ownerConsent: consent,
          beneficiary: beneficiary.trim() || undefined,
          payor: payor.trim() || undefined,
        }),
      });
      if (!response.ok) {
        if (response.status === 409) {
          setConsent(false);
          void refreshAccounts();
        }
        toaster.show(
          (await responseError(response)) ||
            t('ads_failed', 'That did not work. Try again.'),
          'warning'
        );
        return;
      }
      toaster.show(t('ads_account_saved', 'Ad account saved'), 'success');
      setOpen(false);
      onSaved();
    } catch {
      toaster.show(t('ads_link_unknown', 'Could not confirm the linked account. Reload before trying again.'), 'warning');
    } finally {
      setBusy(false);
    }
  };

  return (
    <CardV2
      title={t('ads_account', 'Ad account')}
      subtitle={t(
        'ads_account_hint',
        'Boosts run on your own Meta ad account. Meta bills that account directly; PostDelegate never charges you for ads or handles that money.'
      )}
      actions={
        admin &&
        !channel.readOnly &&
        channel.adAccount &&
        !open && (
          <button type="button" className={buttonV2.ghost} onClick={() => setOpen(true)}>
            {t('ads_change_account', 'Change')}
          </button>
        )
      }
    >
      {channel.readOnly && channel.adAccount && (
        <span className="text-[12.5px] text-[#ffb020]">
          {t(
            'ads_read_only',
            'This channel needs a reconnect, or nothing can boost its posts any more. Its running boosts can still be paused below.'
          )}
        </span>
      )}
      {channel.adAccount && !open ? (
        <span className="text-[13px]">
          <span className="font-[700]">{channel.adAccount.name}</span>
          <span className="text-pdInk3">
            {' '}
            · {channel.adAccount.adAccountId} · {channel.adAccount.currency} ·{' '}
            {t('ads_billed_to', 'billed to {{owner}}', {
              owner: channel.adAccount.owner || channel.adAccount.name,
            })}
          </span>
        </span>
      ) : channel.readOnly ? (
        <span className="text-[12.5px] text-[#ffb020]">
          {t(
            'ads_read_only',
            'This channel needs a reconnect, or nothing can boost its posts any more. Its running boosts can still be paused below.'
          )}
        </span>
      ) : !admin ? (
        <span className="text-[12.5px] text-pdInk3">
          {t('ads_admin_only', 'An admin of this workspace picks the ad account and boosts posts.')}
        </span>
      ) : error ? (
        <div className="flex flex-wrap items-center gap-[8px]">
          <span className="text-[12.5px] text-[#ffb020]">{error.message}</span>
          <a href="/channels" className={buttonV2.ghost}>
            {t('ads_open_channels', 'Open Channels')}
          </a>
        </div>
      ) : isLoading || !accounts ? (
        <span className="text-[12.5px] text-pdInk3">{t('ads_loading', 'Loading…')}</span>
      ) : !accounts.length ? (
        <span className="text-[12.5px] text-pdInk3">
          {t(
            'ads_no_accounts',
            'The connected Facebook user has no ad account. Create one in Meta Ads Manager, then come back.'
          )}
        </span>
      ) : (
        <div className="flex flex-wrap gap-[8px]">
          <select
            aria-label={t('ads_pick_account', 'Pick an ad account')}
            className={clsx(inputV2, '!w-auto min-w-[240px]')}
            value={picked}
            onChange={(e) => setPicked(e.target.value)}
          >
            <option value="">{t('ads_pick_account', 'Pick an ad account')}</option>
            {accounts.map((account) => (
              <option
                key={`${account.adsIntegrationId}|${account.id}`}
                value={`${account.adsIntegrationId}|${account.id}`}
                disabled={!account.active}
              >
                {account.name} · {account.id} · {account.currency} · {account.owner}
                {account.adsIntegrationId !== channel.id
                  ? ` · ${t('ads_through', 'through {{name}}', {
                      name: account.connection,
                    })}`
                  : ''}
                {!account.active ? ` (${t('ads_account_inactive', 'not active')})` : ''}
              </option>
            ))}
          </select>
          {account && (
            <div className="basis-full flex flex-col gap-[8px]">
              <label className="flex items-start gap-[8px] text-[12.5px]">
                <input
                  type="checkbox"
                  className="mt-[2px]"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                <span>
                  {t(
                    'ads_owner_consent',
                    'This ad account belongs to {{owner}} and is billed to them. I am the Facebook user who connected {{connection}}, or they agreed that this workspace boosts posts with it.',
                    { owner: account.owner, connection: account.connection }
                  )}
                </span>
              </label>
              <div className="grid grid-cols-2 mobile:grid-cols-1 gap-[8px]">
                <label className="flex flex-col gap-[4px] text-[12px] text-pdInk3">
                  {t('ads_beneficiary', 'Who the ads benefit (shown in the EU)')}
                  <input
                    className={inputV2}
                    maxLength={100}
                    value={beneficiary}
                    onChange={(e) => setBeneficiary(e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-[4px] text-[12px] text-pdInk3">
                  {t('ads_payor', 'Who pays for the ads (shown in the EU)')}
                  <input
                    className={inputV2}
                    maxLength={100}
                    value={payor}
                    onChange={(e) => setPayor(e.target.value)}
                  />
                </label>
              </div>
            </div>
          )}
          <button
            type="button"
            className={buttonV2.primary}
            disabled={!picked || !consent || busy}
            onClick={save}
          >
            {t('ads_use_account', 'Use this account')}
          </button>
          {channel.adAccount && (
            <button type="button" className={buttonV2.ghost} onClick={() => setOpen(false)}>
              {t('ads_cancel', 'Cancel')}
            </button>
          )}
        </div>
      )}
    </CardV2>
  );
};

const BoostForm: FC<{
  channel: AdsChannel;
  post: BoostablePost;
  onDone: () => void;
  onCancel: () => void;
}> = ({ channel, post, onDone, onCancel }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const account = channel.adAccount!;
  const currency = account.currency;
  const { data: accounts } = useAdAccounts(channel.id);
  const linked = accounts?.find(
    (item) =>
      item.id === account.adAccountId &&
      item.adsIntegrationId === account.adsIntegrationId
  );
  const minimum = linked?.minDailyBudget || 0;
  const ceiling = linked?.maxDailyBudget || 0;

  const [objective, setObjective] = useState<Objective>(
    post.objectives[0] || 'engagement'
  );
  const [daily, setDaily] = useState('');
  const [days, setDays] = useState(7);
  const [countries, setCountries] = useState('US');
  const [categories, setCategories] = useState<Category[]>([]);
  const [noCategory, setNoCategory] = useState(false);
  const [review, setReview] = useState<string | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);

  const dailyBudget = toMinorUnits(daily, currency);
  const total = Number.isFinite(dailyBudget) ? dailyBudget * days : NaN;
  const countryList = parseCountries(countries);

  const problem = !account.linkVersion || !linked?.active ||
      linked.currency !== currency || linked.owner !== account.owner ||
      linked.name !== account.name
    ? t('ads_check_account', 'Check the selected ad account before continuing.')
    : !(dailyBudget > 0)
    ? minorUnitFactor(currency) === 1
      ? t('ads_whole_amount', 'Enter a whole amount without separators.')
      : t('ads_decimal_amount', 'Use up to two decimal places and no thousands separators.')
    : linked && !minimum
    ? t(
        'ads_budget_no_minimum',
        "The ad platform did not say this ad account's minimum daily budget, so the budget can't be checked. Try again later."
      )
    : minimum && dailyBudget < minimum
    ? t('ads_budget_low', "Meta's minimum for this ad account is {{amount}} a day", {
        amount: formatMinor(minimum, currency),
      })
    : ceiling && dailyBudget > ceiling
    ? t(
        'ads_budget_ceiling',
        'PostDelegate allows at most {{amount}} a day on this ad account. Use your ad platform for larger campaigns.',
        { amount: formatMinor(ceiling, currency) }
      )
    : !(Number.isInteger(days) && days >= 1 && days <= MAX_DAYS)
    ? t('ads_days_range', 'Run it for 1 to {{max}} days', { max: MAX_DAYS })
    : !countryList.length || countryList.some((code) => !/^[A-Z]{2}$/.test(code))
    ? t('ads_countries_invalid', 'Enter two-letter country codes, like US or GB')
    : countryList.length > 25
    ? t('ads_countries_many', 'Pick at most 25 countries')
    : !categories.length && !noCategory
    ? t('ads_category_missing', 'Tell us whether the ad is about one of these topics')
    : categories.includes('politics')
    ? t(
        'ads_politics',
        'Ads about social issues, elections or politics need Meta ad authorization and a disclaimer. Create them in Meta Ads Manager.'
      )
    : null;

  const toggleCategory = (category: Category) => {
    setNoCategory(false);
    setCategories((list) =>
      list.includes(category)
        ? list.filter((item) => item !== category)
        : [...list, category]
    );
  };

  const allObjectives: { key: Objective; label: string; hint: string }[] = [
    {
      key: 'engagement',
      label: t('ads_objective_engagement', 'Engagement'),
      hint: t('ads_objective_engagement_hint', 'More reactions, comments and shares'),
    },
    {
      key: 'traffic',
      label: t('ads_objective_traffic', 'Traffic'),
      hint: t('ads_objective_traffic_hint', 'More clicks on the link in the post'),
    },
    {
      key: 'awareness',
      label: t('ads_objective_awareness', 'Awareness'),
      hint: t('ads_objective_awareness_hint', 'Show it to as many people as possible'),
    },
  ];

  // what this post allows: Traffic needs a link, and Instagram posts have
  // none to send people to
  const objectives = allObjectives.filter((item) =>
    post.objectives.includes(item.key)
  );
  // far above the minimum: a typo of a zero costs real money
  const large = !!minimum && dailyBudget >= minimum * 20;

  const categoryLabels: Record<Category, string> = {
    housing: t('ads_category_housing', 'Housing'),
    employment: t('ads_category_employment', 'Employment'),
    financial: t('ads_category_financial', 'Credit and financial services'),
    politics: t('ads_category_politics', 'Social issues, elections or politics'),
  };

  const confirm = async () => {
    if (!review || !understood || problem || busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/ads/${channel.id}/boosts`, {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: review,
          confirmed: understood,
          adAccountId: account.adAccountId,
          adsIntegrationId: account.adsIntegrationId,
          linkVersion: account.linkVersion,
          postId: post.id,
          releaseId: post.releaseId,
          postVersion: post.updatedAt,
          objective,
          dailyBudget,
          days,
          totalBudget: total,
          currency,
          countries: countryList,
          specialAdCategories: categories,
        }),
      });
      if (!response.ok) {
        toaster.show(
          (await responseError(response)) ||
            t('ads_failed', 'That did not work. Try again.'),
          'warning'
        );
        // a new confirmation is a new attempt
        setReview(null);
        setUnderstood(false);
        onDone();
        return;
      }
      const result = await response.json();
      if (!result?.id) throw new Error('Missing boost receipt');
      if (result.status === 'uncertain' || result.status === 'creating') {
        toaster.show(t('ads_check_boost', 'Check the boost status before trying again.'), 'warning');
      } else {
        toaster.show(t('ads_boost_saved', 'Boost saved. Check the delivery status below.'), 'success');
      }
      onDone();
      onCancel();
    } catch {
      // A lost response may still have created the boost. Keep its key.
      toaster.show(t('ads_check_boost', 'Check the boost status before trying again.'), 'warning');
      onDone();
    } finally {
      setBusy(false);
    }
  };

  if (review) {
    const rows: [string, string][] = [
      [t('ads_summary_post', 'Post'), postText(post).slice(0, 120) || t('ads_no_text', 'No text')],
      [t('ads_summary_account', 'Ad account'), `${account.name} (${account.adAccountId})`],
      [t('ads_summary_owner', 'Billed to'), account.owner || account.name],
      [t('ads_summary_connection', 'Connected through'), linked?.connection || account.adsIntegrationId],
      [t('ads_summary_payor', 'Payor'), account.payor || '—'],
      [t('ads_summary_beneficiary', 'Beneficiary'), account.beneficiary || '—'],
      [t('ads_summary_objective', 'Objective'), objectives.find((item) => item.key === objective)!.label],
      [
        t('ads_summary_budget', 'Budget'),
        t('ads_summary_budget_value', 'About {{daily}} a day for {{days}} days', {
          daily: formatMinor(dailyBudget, currency),
          days,
        }),
      ],
      [t('ads_summary_countries', 'Countries'), countryList.join(', ')],
      [
        t('ads_summary_categories', 'Special ad category'),
        categories.length
          ? categories.map((item) => categoryLabels[item]).join(', ')
          : t('ads_category_none', 'None of these'),
      ],
    ];
    return (
      <CardV2
        title={t('ads_review_title', 'Review and confirm the boost')}
        subtitle={t(
          'ads_review_hint',
          'Nothing is created or spent until you confirm.'
        )}
      >
        <dl className="grid grid-cols-[140px_minmax(0,1fr)] gap-x-[12px] gap-y-[6px] text-[13px]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-pdInk3">{label}</dt>
              <dd className="break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {problem && <p role="alert" className="text-[13px] text-[#ffb020]">{problem}</p>}
        {large && (
          <span className="rounded-[10px] border border-[#ff5a5f] bg-[#ff5a5f26] p-[10px] text-[13px] font-[700] text-[#ff5a5f]">
            {t(
              'ads_large_budget',
              'This is {{times}} times the minimum daily budget of this ad account. Check the amount: it is real money billed to {{owner}}.',
              {
                times: Math.floor(dailyBudget / minimum),
                owner: account.owner || account.name,
              }
            )}
          </span>
        )}
        <div className="rounded-[10px] border border-[#c8ff4d55] bg-pdSurface2 p-[12px] flex flex-col gap-[4px]">
          <span className="text-[12px] text-pdInk3">
            {t('ads_max_total', 'Maximum total spend')}
          </span>
          <span className="text-[22px] font-[700] tabular-nums">
            {formatMinor(total, currency)}
          </span>
          <span className="text-[12px] text-pdInk3">
            {t(
              'ads_max_total_hint',
              'Set as a lifetime budget: Meta never spends more than this on the boost, and may spend less. Meta bills your ad account {{account}} directly, PostDelegate never charges you for ads.',
              { account: account.name }
            )}
          </span>
        </div>
        <span className="text-[12px] text-pdInk3">
          {t(
            'ads_review_meta',
            'Meta reviews every ad before it runs, usually within 24 hours, and can reject it. You can pause the boost at any time here.'
          )}
        </span>
        <label className="flex items-start gap-[8px] text-[13px]">
          <input
            type="checkbox"
            className="mt-[3px]"
            checked={understood}
            onChange={(e) => setUnderstood(e.target.checked)}
          />
          <span>
            {t(
              'ads_understood',
              'I understand Meta will charge my ad account up to {{amount}} for this boost.',
              { amount: formatMinor(total, currency) }
            )}
          </span>
        </label>
        <div className="flex flex-wrap gap-[8px]">
          <button
            type="button"
            className={buttonV2.ghost}
            disabled={busy}
            onClick={() => {
              setReview(null);
              setUnderstood(false);
            }}
          >
            {t('ads_back', 'Back')}
          </button>
          <button
            type="button"
            className={buttonV2.primary}
            disabled={!understood || busy || !!problem}
            onClick={confirm}
          >
            {busy
              ? t('ads_boosting', 'Creating the boost…')
              : t('ads_confirm', 'Confirm and boost, up to {{amount}}', {
                  amount: formatMinor(total, currency),
                })}
          </button>
        </div>
      </CardV2>
    );
  }

  return (
    <CardV2
      title={t('ads_boost_title', 'Boost this post')}
      subtitle={postText(post).slice(0, 140) || t('ads_no_text', 'No text')}
      actions={
        <button type="button" className={buttonV2.ghost} onClick={onCancel}>
          {t('ads_cancel', 'Cancel')}
        </button>
      }
    >
      <fieldset className="flex flex-col gap-[6px]">
        <legend className="text-[12.5px] font-[700] mb-[6px]">
          {t('ads_objective', 'Objective')}
        </legend>
        <div className="grid grid-cols-3 mobile:grid-cols-1 gap-[8px]">
          {objectives.map((item) => (
            <label
              key={item.key}
              className={clsx(
                'flex flex-col gap-[2px] p-[10px] rounded-[10px] border cursor-pointer',
                objective === item.key ? 'border-[#7357ff] bg-pdSurface2' : 'border-pdLine'
              )}
            >
              <span className="flex items-center gap-[6px] text-[13px] font-[700]">
                <input
                  type="radio"
                  name="ads-objective"
                  checked={objective === item.key}
                  onChange={() => setObjective(item.key)}
                />
                {item.label}
              </span>
              <span className="text-[11.5px] text-pdInk3">{item.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-3 mobile:grid-cols-1 gap-[8px]">
        <label className="flex flex-col gap-[4px] text-[12.5px] font-[700]">
          {t('ads_daily_budget', 'Daily budget ({{currency}})', { currency })}
          <input
            className={inputV2}
            inputMode="decimal"
            value={daily}
            placeholder={minorUnitFactor(currency) === 1 ? '1000' : '10.00'}
            onChange={(e) => setDaily(e.target.value)}
          />
          {!!minimum && (
            <span className="text-[11.5px] font-[500] text-pdInk3">
              {t('ads_minimum', 'Minimum {{amount}} a day', {
                amount: formatMinor(minimum, currency),
              })}
            </span>
          )}
        </label>
        <label className="flex flex-col gap-[4px] text-[12.5px] font-[700]">
          {t('ads_days', 'Duration (days)')}
          <input
            className={inputV2}
            type="number"
            min={1}
            max={MAX_DAYS}
            value={days}
            onChange={(e) => setDays(Number(e.target.value) || 0)}
          />
        </label>
        <label className="flex flex-col gap-[4px] text-[12.5px] font-[700]">
          {t('ads_countries', 'Countries')}
          <input
            className={inputV2}
            value={countries}
            placeholder="US, GB, CA"
            onChange={(e) => setCountries(e.target.value)}
          />
          <span className="text-[11.5px] font-[500] text-pdInk3">
            {t('ads_countries_hint', 'Two-letter codes, separated by commas')}
          </span>
        </label>
      </div>

      <fieldset className="flex flex-col gap-[6px]">
        <legend className="text-[12.5px] font-[700] mb-[2px]">
          {t('ads_category', 'Is the ad about any of these topics?')}
        </legend>
        <span className="text-[11.5px] text-pdInk3">
          {t(
            'ads_category_hint',
            'Meta requires a special ad category for these topics and limits their targeting. A wrong answer can get the ad rejected or the ad account restricted.'
          )}
        </span>
        <div className="flex flex-wrap gap-[12px] text-[13px]">
          {(Object.keys(categoryLabels) as Category[]).map((category) => (
            <label key={category} className="flex items-center gap-[6px]">
              <input
                type="checkbox"
                checked={categories.includes(category)}
                onChange={() => toggleCategory(category)}
              />
              {categoryLabels[category]}
            </label>
          ))}
          <label className="flex items-center gap-[6px]">
            <input
              type="checkbox"
              checked={noCategory}
              onChange={(e) => {
                setNoCategory(e.target.checked);
                if (e.target.checked) setCategories([]);
              }}
            />
            {t('ads_category_none', 'None of these')}
          </label>
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-[12px]">
        <button
          type="button"
          className={buttonV2.primary}
          disabled={!!problem}
          onClick={() => {
            setUnderstood(false);
            setReview(newKey());
          }}
        >
          {t('ads_review', 'Review boost')}
        </button>
        <span className="text-[12.5px] text-pdInk3">
          {problem ||
            t('ads_total_preview', 'Up to {{amount}} in total', {
              amount: formatMinor(total, currency),
            })}
        </span>
      </div>
    </CardV2>
  );
};

const BoostsCard: FC<{
  channel: AdsChannel;
  posts: BoostablePost[];
}> = ({ channel, posts }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const admin = useAdmin();
  const [busy, setBusy] = useState<string | null>(null);
  const { data, error, mutate } = useBoosts(channel.id);

  const statusLabel: Record<BoostStatus, string> = {
    active: t('ads_status_active', 'Active'),
    completed: t('ads_status_completed', 'Completed'),
    paused: t('ads_status_paused', 'Paused'),
    in_review: t('ads_status_in_review', 'In review'),
    creating: t('ads_status_creating', 'Creating'),
    rejected: t('ads_status_rejected', 'Rejected'),
    failed: t('ads_status_failed', 'Not created'),
    uncertain: t('ads_status_uncertain', 'Check in Meta Ads Manager'),
    with_issues: t('ads_status_with_issues', 'Needs attention'),
    pending_billing: t('ads_status_pending_billing', 'Waiting for payment method'),
    unknown: t('ads_status_unknown', 'Status unavailable'),
    archived: t('ads_status_archived', 'Deleted in Meta'),
  };

  const setActive = async (boost: BoostRow, active: boolean) => {
    if (busy === boost.id) return;
    setBusy(boost.id);
    try {
      if (active && !(await deleteDialog(
        t('ads_resume_spend', 'Resume on the original ad account {{account}}? The lifetime limit stays {{total}} ({{currency}}) including prior spend, through {{end}}.', {
          account: boost.adAccountId,
          total: formatMinor(boost.maxTotal, boost.currency),
          currency: boost.currency,
          end: when(boost.endTime),
        }),
        t('ads_resume', 'Resume'),
        t('ads_resume_title', 'Confirm ad spending'),
        t('cancel', 'Cancel'),
        false
      ))) return;
      const response = await fetch(`/ads/boosts/${boost.id}/status`, {
        method: 'PUT',
        body: JSON.stringify(active ? {
          active,
          confirmed: true,
          adAccountId: boost.adAccountId,
          adsIntegrationId: boost.adsIntegrationId,
          maxTotal: boost.maxTotal,
          currency: boost.currency,
          version: boost.version,
        } : { active }),
      });
      if (!response.ok) {
        void mutate();
        toaster.show(
          (await responseError(response)) ||
            t('ads_failed', 'That did not work. Try again.'),
          'warning'
        );
        return;
      }
      await mutate();
    } catch {
      void mutate();
      toaster.show(t('ads_status_unconfirmed', 'Could not confirm the status. Check Meta Ads Manager.'), 'warning');
    } finally {
      setBusy(null);
    }
  };

  // a boost left unfinished: stopped on the ad platform, its post freed
  const discard = async (boost: BoostRow) => {
    if (
      !(await deleteDialog(
        t(
          'ads_discard_confirm',
          'Stop this boost on the ad platform and discard it? Its post can be boosted again afterwards.'
        ),
        t('ads_discard', 'Discard')
      ))
    ) {
      return;
    }
    setBusy(boost.id);
    try {
      const response = await fetch(`/ads/boosts/${boost.id}/discard`, {
        method: 'POST',
      });
      if (!response.ok) {
        toaster.show(
          (await responseError(response)) ||
            t('ads_failed', 'That did not work. Try again.'),
          'warning'
        );
        return;
      }
      await mutate();
    } finally {
      setBusy(null);
    }
  };

  const number = (value: number | null) =>
    value === null ? '—' : value.toLocaleString();

  return (
    <CardV2
      title={t('ads_boosts', 'Boosted posts')}
      subtitle={t('ads_boosts_hint', 'Results from Meta, updated every minute.')}
    >
      {data?.insightsError && (
        <span className="text-[12.5px] text-[#ffb020]">{data.insightsError}</span>
      )}
      {error && data && (
        <p role="alert" className="text-[12.5px] text-[#ffb020]">
          {t('ads_cached_status', 'Showing the last known status. Refresh failed. You can still pause a boost.')}
        </p>
      )}
      {error && !data ? (
        <span className="text-[12.5px] text-pdInk3">{error.message}</span>
      ) : !data ? (
        <span className="text-[12.5px] text-pdInk3">{t('ads_loading', 'Loading…')}</span>
      ) : !data.boosts.length ? (
        <span className="text-[12.5px] text-pdInk3">
          {t('ads_no_boosts', 'No boosted posts yet.')}
        </span>
      ) : (
        <div className="flex flex-col gap-[10px]">
          {data.boosts.map((boost) => {
            const post = posts.find((item) => item.id === boost.postId);
            // pause works whatever the platform last said, while it may run
            const canPause = admin && boost.canPause && (!!error || boost.status !== 'paused');
            const canResume = admin && !channel.readOnly && !error && boost.canResume && boost.status === 'paused';
            return (
              <div
                key={boost.id}
                className="flex flex-col gap-[6px] p-[10px] rounded-[10px] border border-pdLine"
              >
                <div className="flex flex-wrap items-center gap-[8px]">
                  <span
                    className={clsx(
                      'px-[8px] h-[20px] inline-flex items-center rounded-full text-[11.5px] font-[700]',
                      statusTone[boost.status]
                    )}
                  >
                    {statusLabel[boost.status]}
                  </span>
                  <span className="flex-1 min-w-0 text-[12.5px] truncate">
                    {postText(post) || t('ads_post_unavailable', 'Post')}
                  </span>
                  {canPause && (
                    <button
                      type="button"
                      className={buttonV2.ghost}
                      disabled={busy === boost.id}
                      onClick={() => setActive(boost, false)}
                    >
                      {t('ads_pause', 'Pause')}
                    </button>
                  )}
                  {canResume && (
                    <button
                      type="button"
                      className={buttonV2.ghost}
                      disabled={busy === boost.id}
                      onClick={() => setActive(boost, true)}
                    >
                      {t('ads_resume', 'Resume')}
                    </button>
                  )}
                  {admin && boost.canDiscard && (
                    <button
                      type="button"
                      className={buttonV2.ghost}
                      disabled={busy === boost.id}
                      onClick={() => discard(boost)}
                    >
                      {t('ads_discard', 'Discard')}
                    </button>
                  )}
                </div>
                <span className="text-[11.5px] text-pdInk3">
                  {t('ads_original_account', 'Original ad account')} <bdi>{boost.adAccountId}</bdi> ·{' '}
                  {t('ads_boost_line', '{{daily}} a day · {{days}} days · up to {{total}} · {{countries}} · until {{end}}', {
                    daily: formatMinor(boost.dailyBudget, boost.currency),
                    days: boost.days,
                    total: formatMinor(boost.maxTotal, boost.currency),
                    countries: boost.countries.join(', '),
                    end: when(boost.endTime),
                  })}
                </span>
                {(boost.reviewFeedback || boost.error) && (
                  <span className="text-[12px] text-[#ff5a5f] break-words">
                    {boost.reviewFeedback || boost.error}
                  </span>
                )}
                {boost.spend !== null && (
                  <div className="grid grid-cols-4 mobile:grid-cols-2 gap-[8px] text-[12px]">
                    {[
                      [
                        t('ads_spend', 'Spent'),
                        formatMinor(boost.spend, boost.currency),
                      ],
                      [t('ads_impressions', 'Impressions'), number(boost.impressions)],
                      [t('ads_reach', 'Reach'), number(boost.reach)],
                      [t('ads_clicks', 'Clicks'), number(boost.clicks)],
                    ].map(([label, value]) => (
                      <span key={label} className="flex flex-col">
                        <span className="text-pdInk3">{label}</span>
                        <span className="font-[700] tabular-nums">{value}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </CardV2>
  );
};

export const AdsV2: FC = () => {
  const t = useT();
  const admin = useAdmin();
  const params = useSearchParams();
  const [picked, setPicked] = useState<string | undefined>(
    params?.get('channel') || undefined
  );
  const [post, setPost] = useState<string | undefined>(
    params?.get('post') || undefined
  );

  const { data: channels, error: channelsError, mutate: refreshChannels } =
    useAdsChannels();
  // the linked channel, or the first one until another one is picked
  const channel = useMemo(
    () => channels?.find((item) => item.id === picked) || channels?.[0],
    [channels, picked]
  );
  // a read-only channel only shows its boosts, to pause them
  const { data: posts, error: postsError, isLoading: postsLoading, mutate: refreshPosts } =
    useBoostablePosts(channel?.readOnly ? undefined : channel?.id);
  const { mutate: refreshBoosts } = useBoosts(channel?.id);
  const selected = admin ? posts?.find((item) => item.id === post) : undefined;
  // a link from the calendar to a post that is not among the latest ones
  const missing = !!post && !!posts && !posts.some((item) => item.id === post);

  return (
    <PageV2
      title={t('ads_title', 'Ads')}
      subtitle={t(
        'ads_subtitle',
        'Boost a published Facebook or Instagram post with your own ad account and see what the ads did.'
      )}
      actions={
        !!channels?.length && (
          <select
            aria-label={t('ads_channel', 'Channel')}
            className={clsx(inputV2, '!w-auto')}
            value={channel?.id || ''}
            onChange={(e) => {
              setPicked(e.target.value);
              setPost(undefined);
            }}
          >
            {channels.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        )
      }
    >
      {channelsError && !channel ? (
        <EmptyV2 title={t('ads_error', 'Ads could not be loaded')}>
          {t('ads_error_hint', 'Reload the page to try again.')}
        </EmptyV2>
      ) : !channels ? (
        <span className="text-[12.5px] text-pdInk3">{t('ads_loading', 'Loading…')}</span>
      ) : !channel ? (
        <EmptyV2 title={t('ads_no_channels', 'No channel can boost posts yet')}>
          {t(
            'ads_no_channels_hint',
            'Connect a Facebook Page, and allow ad access, to boost its published posts. Instagram posts are boosted through a Facebook Page the Instagram account is linked to.'
          )}
        </EmptyV2>
      ) : (
        <>
          {channelsError ? (
            <p role="alert" className="text-[12.5px] text-[#ffb020]">
              {t('ads_cached_channels', 'Showing the last known channels. Refresh before starting or resuming a boost.')}
            </p>
          ) : (
            <AdAccountCard channel={channel} onSaved={() => {
              setPost(undefined);
              void refreshChannels();
              void refreshPosts();
            }} />
          )}
          {(channel.readOnly || !channel.adAccount || channelsError) && (
            <BoostsCard channel={channelsError ? { ...channel, readOnly: true } : channel} posts={[]} />
          )}
          {channel.adAccount && !channel.readOnly && !channelsError && (
            <div className="grid grid-cols-[320px_minmax(0,1fr)] tablet:grid-cols-1 gap-[16px] items-start">
              <CardV2 title={t('ads_posts', 'Published posts')}>
                {postsError ? (
                  <span className="text-[12.5px] text-pdInk3">{postsError.message}</span>
                ) : postsLoading ? (
                  <span className="text-[12.5px] text-pdInk3">{t('ads_loading', 'Loading…')}</span>
                ) : !posts?.length ? (
                  <span className="text-[12.5px] text-pdInk3">
                    {t('ads_no_posts', 'No published post of this channel can be boosted yet. Stories can not be boosted.')}
                  </span>
                ) : (
                  <div className="flex flex-col gap-[6px]">
                    {posts.map((item) => {
                      const image = postImage(item);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-pressed={item.id === post}
                          onClick={() => setPost(item.id)}
                          className={clsx(
                            'flex items-center gap-[10px] p-[8px] rounded-[10px] border text-start',
                            item.id === post
                              ? 'border-[#7357ff] bg-pdSurface2'
                              : 'border-pdLine hover:border-pdLine2'
                          )}
                        >
                          {image ? (
                            <img src={image} alt="" className="w-[44px] h-[44px] rounded-[8px] object-cover shrink-0" />
                          ) : (
                            <span className="w-[44px] h-[44px] rounded-[8px] bg-pdSurface2 shrink-0" />
                          )}
                          <span className="flex-1 min-w-0">
                            <span className="block text-[12.5px] truncate">
                              {postText(item) || t('ads_no_text', 'No text')}
                            </span>
                            <span className="block text-[11.5px] text-pdInk3">
                              {when(item.publishDate)}
                            </span>
                          </span>
                          {admin && (
                            <span className="text-[12px] font-[700] text-[#c8ff4d] shrink-0">
                              {t('ads_boost', 'Boost')}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </CardV2>
              <div className="flex flex-col gap-[16px] min-w-0">
                {missing && (
                  <span className="text-[12.5px] text-[#ffb020]">
                    {t(
                      'ads_post_missing',
                      'That post can not be boosted here: it is a story, or not among the {{count}} latest published posts of this channel that can be boosted.',
                      { count: posts?.length || 0 }
                    )}
                  </span>
                )}
                {selected && (
                  <BoostForm
                    key={`${channel.id}-${selected.id}-${selected.releaseId}-${selected.updatedAt}-${channel.adAccount.linkVersion}`}
                    channel={channel}
                    post={selected}
                    onDone={() => {
                      void refreshBoosts();
                      void refreshChannels();
                      void refreshPosts();
                    }}
                    onCancel={() => setPost(undefined)}
                  />
                )}
                <BoostsCard channel={channel} posts={posts || []} />
              </div>
            </div>
          )}
        </>
      )}
    </PageV2>
  );
};
