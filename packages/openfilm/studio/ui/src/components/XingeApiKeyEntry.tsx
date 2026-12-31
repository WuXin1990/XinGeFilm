/**
 * “注册 / 获取 API Key” for 心哥API: one fixed link to the API-keys page
 * (https://xingeapi.traesite.cn/dashboard.html#keys — signed-out visitors are taken to
 * sign-in/register first, then land on that page), with the three steps beside it.
 * Shown where a key is set up (Settings → Services, BYOK own models, custom services)
 * and at the contact entries. Third-party providers keep their own get-key links;
 * this entry never replaces those, and no key ever goes in the URL.
 */
import React from 'react';
import { ExternalLink, KeyRound } from 'lucide-react';
import { useT } from '@/i18n';
import { XINGE_CONTACT } from '@/lib/product-links';

export function XingeApiKeyEntry({ compact = false }: { compact?: boolean }) {
  const t = useT();
  return (
    <div
      data-xinge-api-key-entry=""
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-[8px] border border-[var(--border)] px-3 py-2.5"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {!compact ? (
          <span className="text-[14px] font-medium leading-snug text-[var(--text)]">
            {t('settings.providers.xingeApi.title')}
          </span>
        ) : null}
        <span className="break-words text-[12.5px] leading-relaxed text-[var(--text-muted)]">
          {t('settings.providers.xingeApi.steps')}
        </span>
      </span>
      <a
        href={XINGE_CONTACT.apiKeys}
        target="_blank"
        rel="noreferrer"
        className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] px-3 py-1.5 text-[13.5px] font-medium text-[var(--text)] transition hover:bg-[var(--bg-hover)]"
      >
        <KeyRound size={14} aria-hidden />
        {t('settings.providers.xingeApi.action')}
        <ExternalLink size={12} aria-hidden />
      </a>
    </div>
  );
}
