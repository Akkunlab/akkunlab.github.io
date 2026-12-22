import { OGP_IMAGE } from '@/constants';
import { CONTENT_LABELS, type Locale } from '@/i18n';
import type { NotionRecord } from '@/types';
import { normalizeTagName } from './tagUtils';

// src/articles/*.json の 1 ファイルが 1 記事
interface Article {
  slug: string;
  type: string;
  title: string;
  summary: string;
  category: string | null;
  tags: string[];
  link: string | null;
  event: string | null;
  publish: string;
  updated: string;
  body: string;
  title_en?: string;
  summary_en?: string;
  body_en?: string;
  labels_en?: Record<string, string>;
}

// splitContentByLanguage が英語パートの始まりとみなす区切り
const EN_SECTION = '\n\n---\n\n## English\n\n';
const ID_PREFIX = 'article:';
const FIRST_IMAGE_REGEX = /!\[[^\]]*]\(([^)]+)\)/;

const articles = Object.values(
  import.meta.glob<Article>('/src/articles/*.json', { eager: true, import: 'default' }),
);

const articleLabels: Record<string, string> = Object.assign(
  {},
  ...articles.map(({ labels_en }) => labels_en ?? {}),
);

const getOgImage = (body: string): string => body.match(FIRST_IMAGE_REGEX)?.[1] ?? OGP_IMAGE;

const toRecord = (article: Article): NotionRecord => ({
  id: `${ID_PREFIX}${article.slug}`,
  slug: article.slug,
  types: article.type,
  title: article.title,
  summary: article.summary || undefined,
  title_en: article.title_en || undefined,
  summary_en: article.summary_en || undefined,
  category: article.category ?? undefined,
  tags: article.tags.map(name => ({ id: normalizeTagName(name), name })),
  link: article.link ?? undefined,
  event: article.event ?? undefined,
  publish: article.publish,
  updated: article.updated,
  image: getOgImage(article.body),
});

/**
 * Notion の一覧に記事ファイルを混ぜ、event の降順に並べる。
 * 同じ slug が両方にあるときは記事ファイルを優先する
 */
export const mergeArticles = (records: NotionRecord[], types: string[]): NotionRecord[] => {
  const added = articles.filter(({ type }) => types.includes(type)).map(toRecord);
  if (added.length === 0) return records;

  const slugs = new Set(articles.map(({ slug }) => slug));
  return [...records.filter(({ slug }) => !slug || !slugs.has(slug)), ...added].sort((a, b) =>
    (b.event ?? '').localeCompare(a.event ?? ''),
  );
};

/**
 * 記事ファイルの本文を取得する。Notion のページなら null を返す
 */
export const findArticleContent = (id: string): { content: string; ogImage: string } | null => {
  if (!id.startsWith(ID_PREFIX)) return null;
  const article = articles.find(({ slug }) => slug === id.slice(ID_PREFIX.length));
  if (!article) return null;
  const { body, body_en } = article;
  return {
    content: body_en ? `${body}${EN_SECTION}${body_en}` : body,
    ogImage: getOgImage(body),
  };
};

/**
 * タグの表示名。サイトの対訳表に無ければ、記事ファイルの対訳を使う
 */
export const localizeTag = (name: string, locale: Locale): string =>
  locale === 'ja' ? name : (CONTENT_LABELS[name] ?? articleLabels[name] ?? name);
