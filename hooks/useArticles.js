'use client';
import { useList } from './useList.js';
import { listArticles } from '../services/article-service.js';

/** Paginated articles, optionally filtered by moderation status. */
export function useArticles({ moderationStatus = '' } = {}) {
  return useList(
    ({ cursor }) => listArticles({ cursor, filters: moderationStatus ? [['moderationStatus', '==', moderationStatus]] : [] }),
    [moderationStatus],
  );
}
