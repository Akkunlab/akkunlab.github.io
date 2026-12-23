import { GetObjectCommand, paginateListObjectsV2 } from '@aws-sdk/client-s3';
import { OGP_IMAGE } from '@/constants';
import { CONTENT_LABELS, type Locale } from '@/i18n';
import type { NotionRecord } from '@/types';
import { getR2Config } from './cache';
import { getR2Client } from './imageCache';
import { normalizeTagName } from './tagUtils';

interface Article {
  version: string;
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
const R2_PREFIX = 'articles/';
const FIRST_IMAGE_REGEX = /!\[[^\]]*]\(([^)]+)\)/;

const { MODE } = import.meta.env;

const readArticles = async (): Promise<Article[]> => {
  if (MODE !== 'production' && !getR2Config()) return [];

  const { client, config } = getR2Client();
  const Bucket = config.bucketName;

  const keys: string[] = [];
  const pages = paginateListObjectsV2({ client }, { Bucket, Prefix: R2_PREFIX, Delimiter: '/' });
  for await (const { Contents = [] } of pages) {
    keys.push(...Contents.flatMap(({ Key }) => (Key?.endsWith('.json') ? [Key] : [])));
  }

  return Promise.all(
    keys.map(async Key => {
      const { Body } = await client.send(new GetObjectCommand({ Bucket, Key }));
      if (!Body) throw new Error(`記事ファイルが空: ${Key}`);
      return JSON.parse(await Body.transformToString()) as Article;
    }),
  );
};

let loaded: Promise<Article[]> | undefined;

const loadArticles = (): Promise<Article[]> => {
  loaded ??= readArticles();
  return loaded;
};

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
  version: article.version,
});

export const mergeArticles = async (
  records: NotionRecord[],
  types: string[],
): Promise<NotionRecord[]> => {
  const articles = await loadArticles();
  const added = articles.filter(({ type }) => types.includes(type)).map(toRecord);
  if (added.length === 0) return records;

  const slugs = new Set(articles.map(({ slug }) => slug));
  return [...records.filter(({ slug }) => !slug || !slugs.has(slug)), ...added].sort((a, b) =>
    (b.event ?? '').localeCompare(a.event ?? ''),
  );
};

export const findArticleContent = async (
  id: string,
): Promise<{ content: string; ogImage: string } | null> => {
  if (!id.startsWith(ID_PREFIX)) return null;
  const articles = await loadArticles();
  const article = articles.find(({ slug }) => slug === id.slice(ID_PREFIX.length));
  if (!article) return null;
  const { body, body_en } = article;
  return {
    content: body_en ? `${body}${EN_SECTION}${body_en}` : body,
    ogImage: getOgImage(body),
  };
};

export const createTagLocalizer = async (locale: Locale): Promise<(name: string) => string> => {
  if (locale === 'ja') return name => name;
  const articles = await loadArticles();
  const labels: Record<string, string> = Object.assign(
    {},
    ...articles.map(({ labels_en }) => labels_en ?? {}),
  );
  return name => CONTENT_LABELS[name] ?? labels[name] ?? name;
};
