import type { Language } from '@/i18n';

/**
 * 心哥成片台's own public destinations. No original OpenFilm account, community, download or update
 * entry points anywhere in this app: contact is 心哥's, and the account/community service runs in
 * local mode (see providers/common.mjs XINGE_LOCAL_MODE).
 */
export const XINGE_CONTACT = {
  /** 抖音 account name (no homepage URL is published here: search the name in 抖音) */
  douyin: '心哥｜一个人做AI漫剧',
  api: 'https://xingeapi.traesite.cn',
  /** 注册 / 获取 API Key: the API-keys page (signed-out visitors sign in / register first, then land here) */
  apiKeys: 'https://xingeapi.traesite.cn/dashboard.html#keys',
  github: 'https://github.com/WuXin1990',
  repo: 'https://github.com/WuXin1990/XinGeFilm',
} as const;

export const PRODUCT_LINKS = {
  docs: XINGE_CONTACT.api,
  github: XINGE_CONTACT.repo,
  feedback: `${XINGE_CONTACT.repo}/issues/new/choose`,
} as const;

/** Kept for callers that showed the original community channel: now 心哥's repository. */
export function discordChannel(_language: Language) {
  return { id: 'discord', href: XINGE_CONTACT.repo } as const;
}

export const CREATOR_HANDLE = XINGE_CONTACT.douyin;

/** 心哥's channels that have a public URL. 抖音 is named, not linked (no fabricated homepage URL). */
export const CREATOR_CHANNELS = [
  { id: 'github', href: XINGE_CONTACT.github },
] as const;
