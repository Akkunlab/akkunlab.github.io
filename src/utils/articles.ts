import { OGP_IMAGE } from '@/constants';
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
}

const ID_PREFIX = 'article:';
const FIRST_IMAGE_REGEX = /!\[[^\]]*]\(([^)]+)\)/;

const articles = Object.values(
  import.meta.glob<Article>('/src/articles/*.json', { eager: true, import: 'default' }),
);

const getOgImage = (body: string): string => body.match(FIRST_IMAGE_REGEX)?.[1] ?? OGP_IMAGE;

const toRecord = (article: Article): NotionRecord => ({
  id: `${ID_PREFIX}${article.slug}`,
  slug: article.slug,
  types: article.type,
  title: article.title,
  summary: article.summary || undefined,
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
  return article ? { content: article.body, ogImage: getOgImage(article.body) } : null;
};
