import { phoneMatchesQuery } from '../../platform/common/phone/phone.js';

/** Pure customer list rules. No Nest or Prisma imports. */

export interface SearchableCustomer {
  name: string | null;
  phone: string | null;
  email: string | null;
}

/** Name, email or phone (in any format the old app accepted: 05X, +972, digits only), empty query matches everyone. */
export function matchesCustomerSearch(
  customer: SearchableCustomer,
  query: string,
): boolean {
  const term = query.trim().toLowerCase();
  if (!term) return true;
  return Boolean(
    customer.name?.toLowerCase().includes(term) ||
    phoneMatchesQuery(customer.phone, term) ||
    customer.email?.toLowerCase().includes(term),
  );
}

/** By name in Hebrew order, customers without a name last. */
export function sortByName<T extends { name: string | null }>(
  customers: readonly T[],
): T[] {
  return [...customers].sort((a, b) =>
    (a.name || '￿').localeCompare(b.name || '￿', 'he'),
  );
}
