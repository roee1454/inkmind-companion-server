import { describe, expect, it } from 'vitest';
import { parseBoiCsv, parseFrankfurter } from './usd-rate.parse.js';

const BOI_HEADER =
  'SERIES_CODE,FREQ,BASE_CURRENCY,COUNTER_CURRENCY,UNIT_MEASURE,DATA_TYPE,DATA_SOURCE,TIME_COLLECT,CONF_STATUS,PUB_WEBSITE,UNIT_MULT,COMMENTS,TIME_PERIOD,OBS_VALUE,RELEASE_STATUS';

describe('dollar rate answers', () => {
  it('reads the Bank of Israel representative rate from its CSV', () => {
    const csv = `${BOI_HEADER}\nRER_USD_ILS,D,USD,ILS,ILS,OF00,BOI,,F,Y,0,,2026-12-17,3.363,F\n`;
    expect(parseBoiCsv(csv)).toEqual({ rate: 3.363, date: '2026-12-17', source: 'boi' });
  });

  it('refuses a CSV without the columns or the row', () => {
    expect(parseBoiCsv(BOI_HEADER)).toBeNull();
    expect(parseBoiCsv('a,b\n1,2')).toBeNull();
    expect(parseBoiCsv(`${BOI_HEADER}\nRER_USD_ILS,D,USD,ILS,ILS,OF00,BOI,,F,Y,0,,2026-12-17,,F`)).toBeNull();
  });

  it('reads Frankfurter, and only for the pair asked', () => {
    const body = { date: '2026-12-03', base: 'USD', quote: 'ILS', rate: 3.2609 };
    expect(parseFrankfurter(body, 'ILS')).toEqual({ rate: 3.2609, date: '2026-12-03', source: 'ecb' });
    expect(parseFrankfurter(body, 'EUR')).toBeNull();
    expect(parseFrankfurter({ ...body, rate: 0 }, 'ILS')).toBeNull();
    expect(parseFrankfurter('nope', 'ILS')).toBeNull();
  });
});
