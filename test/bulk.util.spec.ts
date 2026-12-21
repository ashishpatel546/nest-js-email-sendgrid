import { chunkPersonalizations, toUnixSeconds } from '../src/utils/bulk.util';

describe('bulk util', () => {
  it('chunks by recipient count', () => {
    const ps = [
      { to: ['a@x.com', 'b@x.com'] },
      { to: 'c@x.com', cc: 'd@x.com' },
      { to: 'e@x.com' },
    ];
    expect(chunkPersonalizations(ps, 3).map((b) => b.length)).toEqual([1, 2]);
    expect(chunkPersonalizations(ps, 1000)).toHaveLength(1);
  });

  it('throws when a single entry exceeds the limit', () => {
    expect(() => chunkPersonalizations([{ to: ['a@x.com', 'b@x.com'] }], 1)).toThrow();
  });

  it('converts sendAt', () => {
    expect(toUnixSeconds(new Date(1000_500))).toBe(1000);
    expect(() => toUnixSeconds(NaN)).toThrow();
  });
});
