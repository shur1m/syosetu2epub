import { BookmeterShelf, NovelRecord } from '../../shared/types';

/**
 * Maps a Syosetu NovelRecord to one of the 4 canonical shelves
 * (reading, read, stacked, wish) while preserving backward compatibility
 * with legacy 'unread' and 'completed' statuses.
 * Returns null for 'on_hold' / 'dropped'.
 */
export function getNovelCanonicalShelf(novel: NovelRecord): BookmeterShelf | null {
  switch (novel.readingStatus) {
    case 'reading':
      return 'reading';
    case 'completed':
      return 'read';
    case 'stacked':
      return 'stacked';
    case 'wish':
      return 'wish';
    case 'unread':
      return novel.cachedChapters > 0 ? 'stacked' : 'wish';
    default:
      return null;
  }
}

export function hasNewChaptersUpdate(novel: NovelRecord): boolean {
  if (getNovelCanonicalShelf(novel) === 'read') return false;
  return novel.totalRemoteChapters > novel.cachedChapters;
}

export function getBookmeterShelfBadgeClass(shelf: BookmeterShelf): string {
  switch (shelf) {
    case 'reading':
      return 'badge-soft-indigo';
    case 'read':
      return 'badge-soft-matcha';
    case 'stacked':
      return 'badge-soft-ochre';
    case 'wish':
      return 'badge-soft-neutral';
  }
}
