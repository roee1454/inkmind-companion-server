import { TEMPLATE_CATALOG } from './catalog.rules.js';
import {
  afterMetaReport,
  compileWording,
  fillWording,
  isWordingName,
  namedBody,
  rejectionText,
  statusAfterEvent,
  tidyWording,
  wordingLanguage,
  wordingMetaName,
  wordingNotice,
  wordingProblem,
  wordingState,
} from './wording.rules.js';

const HOLD = TEMPLATE_CATALOG.hold_reminder!.variables;
const problem = (body: string, variables = HOLD) => wordingProblem(tidyWording(body), variables);

describe('a wording as Meta takes it', () => {
  it('numbers the variables by first appearance, whatever order the original has', () => {
    expect(compileWording('היי {name}, בשעה {time} ביום {day} מחכים לך, {name}. נתראה')).toEqual({
      text: 'היי {{1}}, בשעה {{2}} ביום {{3}} מחכים לך, {{1}}. נתראה',
      order: ['name', 'time', 'day'],
    });
    expect(compileWording('בלי משתנים בכלל')).toEqual({ text: 'בלי משתנים בכלל', order: [] });
  });

  it("reads Meta's numbers back as the names staff write", () => {
    expect(namedBody('היי {{1}} ✨ ביום {{2}} בשעה {{3}}, עוד {{4}} שעות. {{9}}', ['name', 'day', 'time', 'hoursLeft'])).toBe(
      'היי {name} ✨ ביום {day} בשעה {time}, עוד {hoursLeft} שעות. {{9}}',
    );
  });

  it('fills the values the customer reads, and leaves a name it has no value for', () => {
    expect(fillWording('היי {name}, ב{time}. {other}', { name: 'דנה', time: '10:00' })).toBe('היי דנה, ב10:00. {other}');
  });

  it('drops what Meta refuses in spacing: tabs, runs of spaces, more than one empty line', () => {
    expect(tidyWording('  היי\t{name}   שלום \r\n\n\n\nנתראה  ')).toBe('היי {name} שלום\n\nנתראה');
  });

  it('knows the two languages a wording can be in', () => {
    expect(wordingLanguage('he')).toBe('he');
    expect(wordingLanguage('en_GB')).toBe('en');
    expect(wordingLanguage('fr')).toBeNull();
    expect(wordingLanguage(undefined)).toBeNull();
  });
});

describe("the rules of Meta's review", () => {
  it('accepts the wordings the studio already has', () => {
    expect(problem('היי {name} ✨\nהמועד שלך ביום {day} בשעה {time} עדיין שמור לך. כדי לאשר אותו נשאר להשלים כמה פרטים, והשריון יפוג בעוד {hoursLeft} שעות.\nאפשר לענות כאן ונמשיך מאיפה שעצרנו 🖤')).toBeNull();
    expect(problem('היי {name} ✨\nרק מזכירים שהתחלנו לקבוע לך תור אצלנו.\nכשנוח לך, אפשר לענות כאן ונמשיך מאיפה שעצרנו 🖤')).toBeNull();
    expect(problem('הודעה קבועה בלי שום משתנה')).toBeNull();
  });

  it('refuses an empty wording', () => {
    expect(problem('   \n ')).toBe('הנוסח ריק.');
  });

  it("refuses Meta's own numbering and a brace with no variable in it", () => {
    expect(problem('היי {{1}} מה שלומך היום')).toMatch('סוגריים מסולסלים בודדים');
    expect(problem('היי {name מה שלומך היום אצלנו')).toMatch('סוגר מסולסל בלי משתנה');
    expect(problem('היי {} מה שלומך היום אצלנו')).toMatch('סוגר מסולסל בלי משתנה');
  });

  it('refuses a variable the template is not sent with, by its name', () => {
    expect(problem('היי {name}, המחיר הוא {price} שקלים בלבד')).toBe('המשתנה {price} לא קיים בתבנית הזאת.');
    expect(problem('היי {name}, נתראה אצל {artist} בקרוב מאוד')).toBe('המשתנה {artist} לא קיים בתבנית הזאת.');
  });

  it('refuses a wording that starts or ends with a variable: a mark or an emoji around it is not a word', () => {
    expect(problem('{name} שלום, המועד שלך עדיין שמור')).toMatch('שמתחיל במשתנה');
    expect(problem('✨ {name} שלום, המועד שלך עדיין שמור')).toMatch('שמתחיל במשתנה');
    expect(problem('המועד שלך עדיין שמור לך, {name}')).toMatch('שמסתיים במשתנה');
    expect(problem('המועד שלך עדיין שמור לך, {name}. 🖤')).toMatch('שמסתיים במשתנה');
  });

  it('refuses two variables with no word between them', () => {
    expect(problem('היי {name}, המועד שלך: {day} {time}, עדיין שמור לך אצלנו')).toBe('בין שני משתנים צריכה להיות לפחות מילה אחת.');
    expect(problem('היי {name}, המועד שלך: {day}, {time}, עדיין שמור לך אצלנו')).toBe('בין שני משתנים צריכה להיות לפחות מילה אחת.');
  });

  it('refuses too many variables for the words around them (2x+1 words for x variables)', () => {
    expect(problem('היי {name} ביום {day} בשעה {time} נתראה')).toBe('יש בנוסח 3 משתנים, ומטא דורשת לפחות 7 מילים רגילות לצידם. כרגע יש 4.');
    expect(problem('היי {name} ביום {day} בשעה {time} נתראה אצלנו בסטודיו בשמחה')).toBeNull();
  });

  it('refuses a wording over the length Meta allows', () => {
    expect(problem(`היי {name} ${'מילה '.repeat(210)}סוף`)).toBe('הנוסח ארוך מדי: עד 1024 תווים.');
  });
});

describe('where a wording stands', () => {
  it("reads Meta's status and category as one state", () => {
    expect(wordingState({ metaStatus: 'PENDING', category: 'UTILITY' })).toBe('waiting');
    expect(wordingState({ metaStatus: 'IN_APPEAL', category: 'UTILITY' })).toBe('waiting');
    expect(wordingState({ metaStatus: 'APPROVED', category: 'UTILITY' })).toBe('approved');
    expect(wordingState({ metaStatus: 'APPROVED', category: 'MARKETING' })).toBe('marketing');
    expect(wordingState({ metaStatus: 'REJECTED', category: 'UTILITY' })).toBe('rejected');
    expect(wordingState({ metaStatus: 'PAUSED', category: 'UTILITY' })).toBe('stopped');
    expect(wordingState({ metaStatus: 'DELETED', category: 'UTILITY' })).toBe('stopped');
  });

  it("reads a webhook event as the status it leaves the template in", () => {
    expect(statusAfterEvent('APPROVED')).toBe('APPROVED');
    expect(statusAfterEvent('REINSTATED')).toBe('APPROVED');
    expect(statusAfterEvent('PAUSED')).toBe('PAUSED');
    expect(statusAfterEvent('FLAGGED')).toBeNull();
    expect(statusAfterEvent(null)).toBeNull();
  });

  const waiting = { metaStatus: 'PENDING', category: 'UTILITY', inUse: false };
  const used = { metaStatus: 'APPROVED', category: 'UTILITY', inUse: true };

  it('an approved wording that waited goes into use', () => {
    expect(afterMetaReport(waiting, { status: 'APPROVED' })).toEqual({ metaStatus: 'APPROVED', category: 'UTILITY', inUse: true, outcome: 'approved' });
  });

  it('a wording approved as marketing is never used', () => {
    expect(afterMetaReport(waiting, { status: 'APPROVED', category: 'MARKETING' })).toMatchObject({ inUse: false, outcome: 'marketing' });
    expect(afterMetaReport(used, { category: 'MARKETING' })).toMatchObject({ metaStatus: 'APPROVED', category: 'MARKETING', inUse: false, outcome: 'marketing' });
  });

  it('a refused wording changes nothing for customers', () => {
    expect(afterMetaReport(waiting, { status: 'REJECTED', reason: 'PROMOTIONAL' })).toMatchObject({ metaStatus: 'REJECTED', inUse: false, outcome: 'rejected' });
  });

  it('a wording in use that Meta stops gives its place back, and staff are told only then', () => {
    expect(afterMetaReport(used, { status: 'PAUSED' })).toMatchObject({ inUse: false, outcome: 'stopped' });
    expect(afterMetaReport(waiting, { status: 'DELETED' })).toMatchObject({ inUse: false, outcome: null });
  });

  it('a wording approved again after a stop waits for staff to choose it', () => {
    expect(afterMetaReport({ metaStatus: 'PAUSED', category: 'UTILITY', inUse: false }, { status: 'APPROVED' })).toMatchObject({ inUse: false, outcome: 'restored' });
  });

  it('the same report twice does nothing', () => {
    expect(afterMetaReport(used, { status: 'APPROVED', category: 'UTILITY' })).toEqual({ ...used, outcome: null });
    expect(afterMetaReport(waiting, {})).toEqual({ ...waiting, outcome: null });
  });
});

describe('what staff are told', () => {
  it('says what Meta decided and what customers get now', () => {
    expect(wordingNotice('approved', { label: 'תזכורת לשריון', language: 'he', reason: null })).toEqual({
      title: 'מטא אישרה נוסח חדש',
      message: 'הנוסח החדש של "תזכורת לשריון" אושר, ומעכשיו הוא נשלח ללקוחות.',
      type: 'success',
    });
    expect(wordingNotice('rejected', { label: 'תזכורת לשריון', language: 'en', reason: 'PROMOTIONAL' }).message).toBe(
      'הנוסח החדש של "תזכורת לשריון" (באנגלית) לא אושר: התוכן נראה שיווקי. הנוסח הקודם ממשיך להישלח.',
    );
    expect(wordingNotice('marketing', { label: 'בקשת ביקורת', language: 'he', reason: null }).message).toMatch('ולכן הוא לא נשלח');
  });

  it('puts a refusal in words, and says so when Meta gave no reason', () => {
    expect(rejectionText('INVALID_FORMAT')).toMatch('המבנה לא תקין');
    expect(rejectionText('NONE')).toBe('מטא לא מסרה סיבה');
    expect(rejectionText(null)).toBe('מטא לא מסרה סיבה');
  });
});

describe("a wording's name on Meta", () => {
  it('is the template name with a suffix, and is told apart from an original by it', () => {
    const name = wordingMetaName('hold_reminder', '0a1b2c3d');
    expect(name).toBe('hold_reminder_w0a1b2c3d');
    expect(isWordingName(name, ['hold_reminder'])).toBe(true);
    expect(isWordingName('hold_reminder', ['hold_reminder'])).toBe(false);
    expect(isWordingName('other_w0a1b2c3d', ['hold_reminder'])).toBe(false);
  });
});
