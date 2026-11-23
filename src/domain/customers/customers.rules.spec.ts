import { matchesCustomerSearch, sortByName } from './customers.rules.js';

// Ported from the old app's tests/features/customers/customer-list.test.ts (search and name sort).
const customer = (
  fields: Partial<{
    name: string | null;
    phone: string | null;
    email: string | null;
  }> = {},
) => ({ name: 'x', phone: '0501234567', email: null, ...fields });

describe('matchesCustomerSearch', () => {
  it('matches name, phone or email', () => {
    expect(matchesCustomerSearch(customer({ name: 'נועה' }), 'נוע')).toBe(true);
    expect(matchesCustomerSearch(customer({ email: 'A@B.com' }), 'a@b')).toBe(
      true,
    );
    expect(matchesCustomerSearch(customer(), '')).toBe(true);
    expect(matchesCustomerSearch(customer({ name: 'נועה' }), 'דני')).toBe(
      false,
    );
  });

  it('finds a stored +972 number by a 05X query, and the other way around', () => {
    expect(
      matchesCustomerSearch(customer({ phone: '+972521113333' }), '052-111'),
    ).toBe(true);
    expect(
      matchesCustomerSearch(customer({ phone: '+972521113333' }), '1113333'),
    ).toBe(true);
    expect(
      matchesCustomerSearch(customer({ phone: '0521113333' }), '+97252'),
    ).toBe(true);
    expect(
      matchesCustomerSearch(customer({ phone: '+972521113333' }), '050'),
    ).toBe(false);
  });

  it('treats a customer without a name or phone as not matching a non-empty query', () => {
    expect(
      matchesCustomerSearch({ name: null, phone: null, email: null }, 'נועה'),
    ).toBe(false);
  });
});

describe('sortByName', () => {
  it('orders by Hebrew name with nameless customers last', () => {
    const sorted = sortByName([
      { id: 'b', name: 'בני' },
      { id: 'a', name: 'אבי' },
      { id: 'n', name: null },
    ]);
    expect(sorted.map((c) => c.id)).toEqual(['a', 'b', 'n']);
  });

  it('does not change the input', () => {
    const input = [{ name: 'ב' }, { name: 'א' }];
    sortByName(input);
    expect(input.map((c) => c.name)).toEqual(['ב', 'א']);
  });
});
