import type { DeleteBlocker, DeleteImpactItem } from './data-deletion.dto.js';

export type DeleteCollection =
  'customers' | 'staff' | 'appointments' | 'conversations';

export interface DeleteTarget {
  collection: DeleteCollection;
  id: string;
}

/** A foreign key that refuses the delete is a blocker too. */
export const restrictedBlockers = (
  items: DeleteImpactItem[],
): DeleteBlocker[] =>
  items
    .filter((item) => item.policy === 'restrict')
    .map((item) => ({
      code: 'restricted_relation' as const,
      collection: item.collection,
      count: item.count,
    }));
