import type {
  ExamResultDoc,
  ExamResultSubjectCol,
  ExamStudentSubjectBreakdown,
  ExamStudentTabulationRow,
  GradeRuleItem,
} from '../types/portal';

// -------------------- Bengali Digits --------------------
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBengaliDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] || d);
}

export function localizeDigits(input: string | number, useBnDigits: boolean): string {
  return useBnDigits ? toBengaliDigits(input) : String(input);
}

// -------------------- Number in Words (English) --------------------
const EN_ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const EN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function intToEnWords(num: number): string {
  const n = Math.floor(Math.max(0, num));
  if (n === 0) return 'Zero';
  if (n < 20) return EN_ONES[n];
  if (n < 100) {
    return `${EN_TENS[Math.floor(n / 10)]}${n % 10 ? `-${EN_ONES[n % 10]}` : ''}`;
  }
  if (n < 1000) {
    return `${EN_ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${intToEnWords(n % 100)}` : ''}`;
  }
  if (n < 1000000) {
    return `${intToEnWords(Math.floor(n / 1000))} Thousand${n % 1000 ? ` ${intToEnWords(n % 1000)}` : ''}`;
  }
  return String(n);
}

export function numberToWordsEn(value: number): string {
  if (!Number.isFinite(value)) return 'Zero Only';
  const rounded = Number(value.toFixed(2));
  const intPart = Math.floor(Math.max(0, rounded));
  const fracStr = rounded.toFixed(2).split('.')[1] || '00';
  const trimmedFrac = fracStr.replace(/0+$/, '');
  if (!trimmedFrac) return `${intToEnWords(intPart)} Only`;
  const fracWords = trimmedFrac
    .split('')
    .map((d) => EN_ONES[Number(d)] || 'Zero')
    .join(' ');
  return `${intToEnWords(intPart)} Point ${fracWords} Only`;
}

// -------------------- Number in Words (Bengali) --------------------
const BN_WORDS_0_99: string[] = [
  'শূন্য', 'এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়', 'সাত', 'আট', 'নয়',
  'দশ', 'এগারো', 'বারো', 'তেরো', 'চৌদ্দ', 'পনেরো', 'ষোলো', 'সতেরো', 'আঠারো', 'উনিশ',
  'বিশ', 'একুশ', 'বাইশ', 'তেইশ', 'চব্বিশ', 'পঁচিশ', 'ছাব্বিশ', 'সাতাশ', 'আটাশ', 'ঊনত্রিশ',
  'ত্রিশ', 'একত্রিশ', 'বত্রিশ', 'তেত্রিশ', 'চৌত্রিশ', 'পঁয়ত্রিশ', 'ছত্রিশ', 'সাঁইত্রিশ', 'আটত্রিশ', 'ঊনচল্লিশ',
  'চল্লিশ', 'একচল্লিশ', 'বিয়াল্লিশ', 'তেতাল্লিশ', 'চুয়াল্লিশ', 'পঁয়তাল্লিশ', 'ছেচল্লিশ', 'সাতচল্লিশ', 'আটচল্লিশ', 'ঊনপঞ্চাশ',
  'পঞ্চাশ', 'একান্ন', 'বায়ান্ন', 'তিপ্পান্ন', 'চুয়ান্ন', 'পঞ্চান্ন', 'ছাপ্পান্ন', 'সাতান্ন', 'আটান্ন', 'ঊনষাট',
  'ষাট', 'একষট্টি', 'বাষট্টি', 'তেষট্টি', 'চৌষট্টি', 'পঁয়ষট্টি', 'ছেষট্টি', 'সাতষট্টি', 'আটষট্টি', 'ঊনসত্তর',
  'সত্তর', 'একাত্তর', 'বাহাত্তর', 'তিয়াত্তর', 'চুয়াত্তর', 'পঁচাত্তর', 'ছিয়াত্তর', 'সাতাত্তর', 'আটাত্তর', 'ঊনআশি',
  'আশি', 'একাশি', 'বিরাশি', 'তিরাশি', 'চুরাশি', 'পঁচাশি', 'ছিয়াশি', 'সাতাশি', 'আটাশি', 'ঊননব্বই',
  'নব্বই', 'একানব্বই', 'বিরানব্বই', 'তিরানব্বই', 'চুরানব্বই', 'পঁচানব্বই', 'ছিয়ানব্বই', 'সাতানব্বই', 'আটানব্বই', 'নিরানব্বই',
];

function intToBnWords(num: number): string {
  const n = Math.floor(Math.max(0, num));
  if (n < 100) return BN_WORDS_0_99[n] || toBengaliDigits(n);
  if (n < 1000) {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    return `${BN_WORDS_0_99[h]}শত${rem ? ` ${intToBnWords(rem)}` : ''}`;
  }
  if (n < 100000) {
    const th = Math.floor(n / 1000);
    const rem = n % 1000;
    return `${intToBnWords(th)} হাজার${rem ? ` ${intToBnWords(rem)}` : ''}`;
  }
  if (n < 10000000) {
    const lk = Math.floor(n / 100000);
    const rem = n % 100000;
    return `${intToBnWords(lk)} লক্ষ${rem ? ` ${intToBnWords(rem)}` : ''}`;
  }
  return toBengaliDigits(n);
}

export function numberToWordsBn(value: number): string {
  if (!Number.isFinite(value)) return 'শূন্য মাত্র';
  const rounded = Number(value.toFixed(2));
  const intPart = Math.floor(Math.max(0, rounded));
  const fracStr = rounded.toFixed(2).split('.')[1] || '00';
  const trimmedFrac = fracStr.replace(/0+$/, '');
  if (!trimmedFrac) return `${intToBnWords(intPart)} মাত্র`;
  const fracWords = trimmedFrac
    .split('')
    .map((d) => BN_WORDS_0_99[Number(d)] || 'শূন্য')
    .join(' ');
  return `${intToBnWords(intPart)} দশমিক ${fracWords} মাত্র`;
}

// -------------------- Bengali Transcript Localization Helpers --------------------
const SUBJECT_BN_MAP: Record<string, string> = {
  bangla: 'বাংলা',
  bengali: 'বাংলা',
  english: 'ইংরেজি',
  mathematics: 'গণিত',
  math: 'গণিত',
  'general mathematics': 'সাধারণ গণিত',
  'general math': 'সাধারণ গণিত',
  'higher mathematics': 'উচ্চতর গণিত',
  'higher math': 'উচ্চতর গণিত',
  'religion studies': 'ধর্ম ও নৈতিক শিক্ষা',
  'religion & moral education': 'ধর্ম ও নৈতিক শিক্ষা',
  'religion and moral education': 'ধর্ম ও নৈতিক শিক্ষা',
  religion: 'ধর্ম শিক্ষা',
  'islam & moral education': 'ইসলাম ও নৈতিক শিক্ষা',
  'islam and moral education': 'ইসলাম ও নৈতিক শিক্ষা',
  'islam studies': 'ইসলাম শিক্ষা',
  'islamic studies': 'ইসলাম শিক্ষা',
  islam: 'ইসলাম শিক্ষা',
  'hindu religion': 'হিন্দুধর্ম ও নৈতিক শিক্ষা',
  'hinduism': 'হিন্দুধর্ম ও নৈতিক শিক্ষা',
  'christian religion': 'খ্রিস্টধর্ম ও নৈতিক শিক্ষা',
  'buddhist religion': 'বৌদ্ধধর্ম ও নৈতিক শিক্ষা',
  ict: 'তথ্য ও যোগাযোগ প্রযুক্তি',
  'information and communication technology': 'তথ্য ও যোগাযোগ প্রযুক্তি',
  'information & communication technology': 'তথ্য ও যোগাযোগ প্রযুক্তি',
  'bd & global studies': 'বাংলাদেশ ও বিশ্বপরিচয়',
  'bd and global studies': 'বাংলাদেশ ও বিশ্বপরিচয়',
  'bangladesh & global studies': 'বাংলাদেশ ও বিশ্বপরিচয়',
  'bangladesh and global studies': 'বাংলাদেশ ও বিশ্বপরিচয়',
  bgs: 'বাংলাদেশ ও বিশ্বপরিচয়',
  science: 'বিজ্ঞান',
  'general science': 'সাধারণ বিজ্ঞান',
  physics: 'পদার্থবিজ্ঞান',
  chemistry: 'রসায়ন',
  biology: 'জীববিজ্ঞান',
  'agriculture studies': 'কৃষি শিক্ষা',
  agriculture: 'কৃষি শিক্ষা',
  'home science': 'গার্হস্থ্য বিজ্ঞান',
  'physical education': 'শারীরিক শিক্ষা',
  'arts & crafts': 'চারু ও কারুকলা',
  'arts and crafts': 'চারু ও কারুকলা',
  'work & life oriented education': 'কর্ম ও জীবনমুখী শিক্ষা',
  'career education': 'ক্যারিয়ার শিক্ষা',
  accounting: 'হিসাববিজ্ঞান',
  'finance & banking': 'ফিন্যান্স ও ব্যাংকিং',
  'finance and banking': 'ফিন্যান্স ও ব্যাংকিং',
  'business entrepreneurship': 'ব্যবসায় উদ্যোগ',
  'business organization': 'ব্যবসায় সংগঠন ও ব্যবস্থাপনা',
  management: 'ব্যবস্থাপনা',
  marketing: 'বিপণন',
  economics: 'অর্থনীতি',
  civics: 'পৌরনীতি ও নাগরিকতা',
  'civics & citizenship': 'পৌরনীতি ও নাগরিকতা',
  'civics & good governance': 'পৌরনীতি ও সুশাসন',
  history: 'ইতিহাস',
  'history & world civilization': 'বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা',
  'islamic history': 'ইসলামের ইতিহাস ও সংস্কৃতি',
  geography: 'ভূগোল ও পরিবেশ',
  'geography & environment': 'ভূগোল ও পরিবেশ',
  sociology: 'সমাজবিজ্ঞান',
  'social work': 'সমাজকর্ম',
  logic: 'যুক্তিবিদ্যা',
  psychology: 'মনোবিজ্ঞান',
  statistics: 'পরিসংখ্যান',
  'social science': 'সমাজবিজ্ঞান',
  arabic: 'আরবি',
  quran: 'কুরআন মাজিদ ও তাজভিদ',
  'quran majid': 'কুরআন মাজিদ ও তাজভিদ',
  hadith: 'হাদিস শরিফ',
  fiqh: 'ফিকাহ',
  aqaid: 'আকাইদ ও ফিকাহ',
};

const BN_PAPER_1_RE = /\s+(1st|first|i)(?:\s+(paper|part))?$/i;
const BN_PAPER_2_RE = /\s+(2nd|second|ii)(?:\s+(paper|part))?$/i;

export function localizeSubjectName(name: string, isBn: boolean): string {
  if (!isBn) return name;
  const trimmed = name.trim();
  const lower = trimmed.toLowerCase().replace(/\s+/g, ' ');
  if (SUBJECT_BN_MAP[lower]) return SUBJECT_BN_MAP[lower];

  let paperSuffix = '';
  let base = trimmed;
  if (BN_PAPER_1_RE.test(trimmed)) {
    paperSuffix = ' ১ম';
    base = trimmed.replace(BN_PAPER_1_RE, '').trim();
  } else if (BN_PAPER_2_RE.test(trimmed)) {
    paperSuffix = ' ২য়';
    base = trimmed.replace(BN_PAPER_2_RE, '').trim();
  }

  const baseLower = base.toLowerCase().replace(/\s+/g, ' ');
  if (SUBJECT_BN_MAP[baseLower]) {
    return `${SUBJECT_BN_MAP[baseLower]}${paperSuffix}`;
  }
  return paperSuffix ? `${base}${paperSuffix}` : trimmed;
}

const SHORT_SUBJECT_EN_MAP: Record<string, string> = {
  bangla: 'Ban',
  bengali: 'Ban',
  english: 'Eng',
  mathematics: 'Math',
  math: 'Math',
  'general math': 'Math',
  'higher math': 'H.Math',
  'higher mathematics': 'H.Math',
  religion: 'Rel.',
  'islam and moral education': 'Islam',
  'islam studies': 'Islam',
  'islamic studies': 'Islam',
  islam: 'Islam',
  'hindu religion': 'Hindu',
  hinduism: 'Hindu',
  'christian religion': 'Christ.',
  'buddhist religion': 'Budd.',
  ict: 'ICT',
  'information and communication technology': 'ICT',
  'information & communication technology': 'ICT',
  'bd & global studies': 'BGS',
  'bd and global studies': 'BGS',
  'bangladesh & global studies': 'BGS',
  'bangladesh and global studies': 'BGS',
  bgs: 'BGS',
  science: 'Sci',
  'general science': 'Sci',
  physics: 'Phy',
  chemistry: 'Chem',
  biology: 'Bio',
  'agriculture studies': 'Agri',
  agriculture: 'Agri',
  'home science': 'H.Sci',
  'physical education': 'P.Ed',
  'arts & crafts': 'Arts',
  'arts and crafts': 'Arts',
  'work & life oriented education': 'W.Life',
  'career education': 'Career',
  accounting: 'Acct',
  'finance & banking': 'Fin.',
  'finance and banking': 'Fin.',
  'business entrepreneurship': 'B.Ent',
  'business organization': 'B.Org',
  management: 'Mgmt',
  marketing: 'Mktg',
  economics: 'Econ',
  civics: 'Civics',
  'civics & citizenship': 'Civics',
  'civics & good governance': 'Civics',
  history: 'Hist',
  'history & world civilization': 'Hist',
  'islamic history': 'I.Hist',
  geography: 'Geog',
  'geography & environment': 'Geog',
  sociology: 'Socio',
  'social work': 'S.Work',
  logic: 'Logic',
  psychology: 'Psych',
  statistics: 'Stat',
  'social science': 'S.Sci',
  arabic: 'Arab',
  quran: 'Quran',
  'quran majid': 'Quran',
  hadith: 'Hadith',
  fiqh: 'Fiqh',
  aqaid: 'Aqaid',
};

const SHORT_SUBJECT_BN_MAP: Record<string, string> = {
  bangla: 'বাংলা',
  bengali: 'বাংলা',
  english: 'ইংরেজি',
  mathematics: 'গণিত',
  math: 'গণিত',
  'general math': 'গণিত',
  'higher math': 'উ.গণিত',
  'higher mathematics': 'উ.গণিত',
  religion: 'ধর্ম',
  'islam and moral education': 'ইসলাম',
  'islam studies': 'ইসলাম',
  'islamic studies': 'ইসলাম',
  islam: 'ইসলাম',
  'hindu religion': 'হিন্দু',
  hinduism: 'হিন্দু',
  'christian religion': 'খ্রিস্ট',
  'buddhist religion': 'বৌদ্ধ',
  ict: 'আইসিটি',
  'information and communication technology': 'আইসিটি',
  'information & communication technology': 'আইসিটি',
  'bd & global studies': 'বা.ও বি.',
  'bd and global studies': 'বা.ও বি.',
  'bangladesh & global studies': 'বা.ও বি.',
  'bangladesh and global studies': 'বা.ও বি.',
  bgs: 'বা.ও বি.',
  science: 'বিজ্ঞান',
  'general science': 'বিজ্ঞান',
  physics: 'পদার্থ',
  chemistry: 'রসায়ন',
  biology: 'জীববিজ্ঞান',
  'agriculture studies': 'কৃষি',
  agriculture: 'কৃষি',
  'home science': 'গার্হস্থ্য',
  'physical education': 'শা.শিক্ষা',
  'arts & crafts': 'চারু ও কা.',
  'arts and crafts': 'চারু ও কা.',
  'work & life oriented education': 'কর্মশিক্ষা',
  'career education': 'ক্যারিয়ার',
  accounting: 'হিসাববি.',
  'finance & banking': 'ফিন্যান্স',
  'finance and banking': 'ফিন্যান্স',
  'business entrepreneurship': 'ব্য.উদ্যোগ',
  'business organization': 'ব্য.সংগঠন',
  management: 'ব্যবস্থাপনা',
  marketing: 'বিপণন',
  economics: 'অর্থনীতি',
  civics: 'পৌরনীতি',
  'civics & citizenship': 'পৌরনীতি',
  'civics & good governance': 'পৌরনীতি',
  history: 'ইতিহাস',
  'history & world civilization': 'ইতিহাস',
  'islamic history': 'ই.ইতিহাস',
  geography: 'ভূগোল',
  'geography & environment': 'ভূগোল',
  sociology: 'সমাজবি.',
  'social work': 'সমাজকর্ম',
  logic: 'যুক্তিবি.',
  psychology: 'মনোবি.',
  statistics: 'পরিসংখ্যান',
  'social science': 'সমাজবি.',
  arabic: 'আরবি',
  quran: 'কুরআন',
  'quran majid': 'কুরআন',
  hadith: 'হাদিস',
  fiqh: 'ফিকাহ',
  aqaid: 'আকাইদ',
};

export function formatShortSubjectName(name: string, isBn: boolean): string {
  const trimmed = name.trim();
  const parsed = stripPaperSuffix(trimmed);
  const baseLower = parsed.base.toLowerCase().replace(/\s+/g, ' ');
  const dict = isBn ? SHORT_SUBJECT_BN_MAP : SHORT_SUBJECT_EN_MAP;
  let shortBase = dict[baseLower];
  if (!shortBase) {
    shortBase = isBn
      ? localizeSubjectName(parsed.base, true)
      : parsed.base.length > 10
        ? `${parsed.base.slice(0, 9)}.`
        : parsed.base;
  }
  if (parsed.paper === 1) return isBn ? `${shortBase} ১ম` : `${shortBase}-1`;
  if (parsed.paper === 2) return isBn ? `${shortBase} ২য়` : `${shortBase}-2`;
  return shortBase;
}

const CLASS_BN_MAP: Record<string, string> = {
  play: 'প্লে',
  nursery: 'নার্সারি',
  kg: 'কেজি',
  'pre-primary': 'প্রাক-প্রাথমিক',
  one: '১ম',
  two: '২য়',
  three: '৩য়',
  four: '৪র্থ',
  five: '৫ম',
  six: 'ষষ্ঠ',
  seven: 'সপ্তম',
  eight: 'অষ্টম',
  nine: 'নবম',
  ten: 'দশম',
  eleven: 'একাদশ',
  twelve: 'দ্বাদশ',
  '1': '১ম',
  '2': '২য়',
  '3': '৩য়',
  '4': '৪র্থ',
  '5': '৫ম',
  '6': 'ষষ্ঠ',
  '7': 'সপ্তম',
  '8': 'অষ্টম',
  '9': 'নবম',
  '10': 'দশম',
  '11': 'একাদশ',
  '12': 'দ্বাদশ',
  'class 6': 'ষষ্ঠ',
  'class 7': 'সপ্তম',
  'class 8': 'অষ্টম',
  'class 9': 'নবম',
  'class 10': 'দশম',
  'hsc 1st': 'একাদশ',
  'hsc 2nd': 'দ্বাদশ',
  'hsc-1': 'একাদশ',
  'hsc-2': 'দ্বাদশ',
  'alim 1st': 'আলিম ১ম',
  'alim 2nd': 'আলিম ২য়',
  'dakhil 9': 'দাখিল ৯ম',
  'dakhil 10': 'দাখিল ১০ম',
};

const SHIFT_BN_MAP: Record<string, string> = {
  morning: 'প্রভাতী',
  day: 'দিবা',
  evening: 'সন্ধ্যা',
  night: 'রাত্রিকালীন',
  general: 'সাধারণ',
};

const SECTION_BN_MAP: Record<string, string> = {
  a: 'ক',
  b: 'খ',
  c: 'গ',
  d: 'ঘ',
  e: 'ঙ',
  f: 'চ',
  g: 'ছ',
  h: 'জ',
};

const GROUP_BN_MAP: Record<string, string> = {
  science: 'বিজ্ঞান',
  humanities: 'মানবিক',
  arts: 'মানবিক',
  'business studies': 'ব্যবসায় শিক্ষা',
  business: 'ব্যবসায় শিক্ষা',
  commerce: 'ব্যবসায় শিক্ষা',
  common: 'সাধারণ',
  general: 'সাধারণ',
};

export function localizeClassName(name: string, isBn: boolean): string {
  if (!isBn) return name;
  const trimmed = name.trim();
  const key = trimmed.toLowerCase().replace(/\s+/g, ' ');
  return CLASS_BN_MAP[key] || trimmed;
}

export function localizeShift(shift: string, isBn: boolean): string {
  if (!isBn) return shift;
  const trimmed = shift.trim();
  const key = trimmed.toLowerCase();
  return SHIFT_BN_MAP[key] || trimmed;
}

export function localizeSection(section: string, isBn: boolean): string {
  if (!isBn) return section;
  const trimmed = section.trim();
  const key = trimmed.toLowerCase();
  return SECTION_BN_MAP[key] || trimmed;
}

export function localizeGroup(group: string, isBn: boolean): string {
  if (!isBn) return group;
  const trimmed = group.trim();
  const key = trimmed.toLowerCase();
  return GROUP_BN_MAP[key] || trimmed;
}

export function formatClassShiftLabel(
  className: string,
  shift: string | undefined,
  section: string,
  group: string | undefined,
  isBn: boolean
): string {
  const cls = localizeClassName(className || '', isBn).trim();
  const sh = shift ? localizeShift(shift, isBn).trim() : '';
  const sec = localizeSection(section || '', isBn).trim();
  const main = [cls, sh, sec].filter(Boolean).join('-');
  const grpRaw = (group || '').trim();
  const grpLower = grpRaw.toLowerCase();
  const hasSpecificGroup =
    Boolean(grpRaw) && grpLower !== 'common' && grpLower !== 'general' && grpLower !== 'n/a' && grpLower !== '-';
  if (!hasSpecificGroup) return main;
  return `${main} (${localizeGroup(grpRaw, isBn)})`;
}

export function localizeExamTitle(title: string, isBn: boolean): string {
  if (!isBn) return title;
  const trimmed = title.trim();
  const rules: Array<[RegExp, string]> = [
    [/^annual\s*(final)?\s*exam(ination)?$/i, 'বার্ষিক পরীক্ষা'],
    [/^final\s*exam(ination)?$/i, 'বার্ষিক পরীক্ষা'],
    [/^half[\s-]*yearly\s*exam(ination)?$/i, 'অর্ধবার্ষিক পরীক্ষা'],
    [/^mid[\s-]*term\s*exam(ination)?$/i, 'মধ্যসাময়িক পরীক্ষা'],
    [/^pre[\s-]*test\s*(exam(ination)?)?$/i, 'প্রাক-নির্বাচনী পরীক্ষা'],
    [/^test\s*exam(ination)?$/i, 'নির্বাচনী পরীক্ষা'],
    [/^model\s*test$/i, 'মডেল টেস্ট'],
    [/^(1st|first)\s*term\s*(exam(ination)?)?$/i, '১ম সাময়িক পরীক্ষা'],
    [/^(2nd|second)\s*term\s*(exam(ination)?)?$/i, '২য় সাময়িক পরীক্ষা'],
    [/^(3rd|third)\s*term\s*(exam(ination)?)?$/i, '৩য় সাময়িক পরীক্ষা'],
    [/^(1st|first)\s*semester\s*(exam(ination)?)?$/i, '১ম সেমিস্টার পরীক্ষা'],
    [/^(2nd|second)\s*semester\s*(exam(ination)?)?$/i, '২য় সেমিস্টার পরীক্ষা'],
    [/^class\s*test$/i, 'শ্রেণি পরীক্ষা'],
    [/^monthly\s*test$/i, 'মাসিক পরীক্ষা'],
    [/^weekly\s*test$/i, 'সাপ্তাহিক পরীক্ষা'],
    [/^tutorial\s*(exam(ination)?)?$/i, 'টিউটোরিয়াল পরীক্ষা'],
    [/^year[\s-]*final\s*(exam(ination)?)?$/i, 'বর্ষ সমাপনী পরীক্ষা'],
  ];
  for (const [re, bn] of rules) {
    if (re.test(trimmed)) return bn;
  }
  return trimmed
    .replace(/\bAnnual\b/gi, 'বার্ষিক')
    .replace(/\bHalf[\s-]*Yearly\b/gi, 'অর্ধবার্ষিক')
    .replace(/\bPre[\s-]*Test\b/gi, 'প্রাক-নির্বাচনী')
    .replace(/\bTest\b/gi, 'নির্বাচনী')
    .replace(/\bFinal\b/gi, 'চূড়ান্ত')
    .replace(/\bFirst Term\b|\b1st Term\b/gi, '১ম সাময়িক')
    .replace(/\bSecond Term\b|\b2nd Term\b/gi, '২য় সাময়িক')
    .replace(/\bThird Term\b|\b3rd Term\b/gi, '৩য় সাময়িক')
    .replace(/\bExamination\b|\bExam\b/gi, 'পরীক্ষা');
}

export function localizeConduct(rating: string, isBn: boolean): string {
  if (!isBn) return rating;
  const map: Record<string, string> = {
    Excellent: 'অতি উত্তম',
    'Very Good': 'খুব ভালো',
    Good: 'ভালো',
    Satisfactory: 'সন্তোষজনক',
    'Needs Improvement': 'উন্নতি প্রয়োজন',
  };
  return map[rating] || rating;
}

const BN_MONTHS_SHORT = [
  'জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে',
];
const EN_MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function formatDateLocalized(date: Date, isBn: boolean, useBnDigits: boolean): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = isBn ? BN_MONTHS_SHORT[date.getMonth()] : EN_MONTHS_SHORT[date.getMonth()];
  const year = date.getFullYear();
  return localizeDigits(`${day} ${month} ${year}`, useBnDigits);
}

export function formatDobLocalized(raw: string, isBn: boolean, useBnDigits: boolean): string {
  const trimmed = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!iso) return localizeDigits(trimmed, useBnDigits);
  const mIdx = Number(iso[2]) - 1;
  const month = isBn ? BN_MONTHS_SHORT[mIdx] : EN_MONTHS_SHORT[mIdx];
  if (!month) return localizeDigits(trimmed, useBnDigits);
  return localizeDigits(`${Number(iso[3])} ${month} ${iso[1]}`, useBnDigits);
}

export function getOrdinalLocalized(n: number, isBn: boolean): string {
  if (isBn) {
    const special: Record<number, string> = {
      1: '১ম',
      2: '২য়',
      3: '৩য়',
      4: '৪র্থ',
      5: '৫ম',
      6: '৬ষ্ঠ',
      7: '৭ম',
      8: '৮ম',
      9: '৯ম',
      10: '১০ম',
    };
    return special[n] || `${toBengaliDigits(n)}তম`;
  }
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

// -------------------- Verification Checksum & URL --------------------
export function computeTranscriptVerificationCode(
  instituteId: string,
  resultDoc: ExamResultDoc,
  row: ExamStudentTabulationRow
): string {
  const marksDigest = resultDoc.subjectColumns
    .map((col) => {
      const sub = row.subjects[col.subjectId];
      if (!sub) return '';
      return `${col.subjectCode}:${sub.total}:${sub.absent ? 'A' : 'P'}`;
    })
    .filter(Boolean)
    .join('|');
  const seed = `${instituteId}|${resultDoc.resultId}|${row.studentId}|${row.totalObtained}|${row.gpa.toFixed(2)}|${row.letterGrade}|${marksDigest}`;

  let h1 = 0xdeadbeef ^ seed.length;
  let h2 = 0x41c6ce57 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const raw =
    (h1 >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(0, 6) +
    (h2 >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(0, 6);
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function buildTranscriptSerial(
  instituteCode: string,
  academicYear: string,
  studentCode: string,
  roll: string,
  studentId: string
): string {
  const cleanCode = (instituteCode || 'INST').replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'INST';
  const cleanYear = (academicYear || '').replace(/[^0-9]/g, '').slice(-4) || '2026';
  const cleanStu = (studentCode || roll || studentId).replace(/[^A-Za-z0-9]/g, '').slice(-6);
  return `TR-${cleanCode}-${cleanYear}-${cleanStu}`;
}

export function computePublicTranscriptToken(
  instituteId: string,
  resultId: string,
  studentId: string,
  verifyCode: string
): string {
  const seed = `pt-v1|${instituteId}|${resultId}|${studentId}|${verifyCode}`;
  let h1 = 0x811c9dc5 ^ seed.length;
  let h2 = 0x9e3779b9 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 16777619);
    h2 = Math.imul(h2 ^ ch, 2246822507);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 15), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const partA =
    (h1 >>> 0).toString(36).toLowerCase().padStart(6, '0').slice(0, 6) +
    (h2 >>> 0).toString(36).toLowerCase().padStart(6, '0').slice(0, 6);
  const cleanVc = verifyCode.replace(/[^A-Za-z0-9]/g, '').toLowerCase().slice(0, 12);
  return `tr_${partA}_${cleanVc}`;
}

export function buildVerifyUrl(params: {
  origin?: string;
  instituteCode: string;
  instituteName: string;
  serialNo: string;
  studentName: string;
  studentCode: string;
  roll: string;
  className: string;
  examTitle: string;
  totalObtained: number;
  totalFull: number;
  gpa: number;
  grade: string;
  passed: boolean;
  verifyCode: string;
  publicToken?: string;
  compact?: boolean;
}): string {
  const base =
    params.origin ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://institute-teal-five.vercel.app');
  const q = new URLSearchParams();
  q.set('verify', '1');
  if (params.publicToken) {
    q.set('pt', params.publicToken);
    q.set('vc', params.verifyCode);
    return `${base}/?${q.toString()}`;
  }
  q.set('eiin', params.instituteCode || '');
  q.set('sl', params.serialNo);
  q.set('id', params.studentCode);
  q.set('r', params.roll);
  q.set('t', `${params.totalObtained}/${params.totalFull}`);
  q.set('gpa', params.gpa.toFixed(2));
  q.set('g', params.grade);
  q.set('st', params.passed ? 'P' : 'F');
  q.set('vc', params.verifyCode);
  // Keep QR URL ultra-compact so low-version QR codes scan instantly even at 20mm print size!
  if (!params.compact) {
    q.set('inst', params.instituteName.slice(0, 48));
    q.set('n', params.studentName.slice(0, 36));
    q.set('c', params.className.slice(0, 20));
    q.set('ex', params.examTitle.slice(0, 32));
  }
  return `${base}/?${q.toString()}`;
}

// -------------------- Combined 1st & 2nd Paper Grouping --------------------
export interface SubjectDisplayRow {
  col: ExamResultSubjectCol;
  sub: ExamStudentSubjectBreakdown;
  groupKey?: string;
  groupLabel?: string;
  paperIndex?: 0 | 1;
  combined?: {
    total: number;
    fullMarks: number;
    p1Total: number;
    p2Total: number;
    p1Absent: boolean;
    p2Absent: boolean;
    p1Passed: boolean;
    p2Passed: boolean;
    grade: string;
    gpa: number;
    passed: boolean;
    absentAll: boolean;
    isOptional: boolean;
    failedReason?: 'absent' | 'paper_fail' | 'total_fail';
  };
}

const PAPER_1_RE = /\s+(1st|first|i|১ম|প্রথম)(?:\s+(paper|part|পত্র))?$/i;
const PAPER_2_RE = /\s+(2nd|second|ii|২য়|২য়|দ্বিতীয়|দ্বিতীয়)(?:\s+(paper|part|পত্র))?$/i;

export function stripPaperSuffix(name: string): { base: string; paper: 1 | 2 | null } {
  const trimmed = name.trim();
  if (PAPER_1_RE.test(trimmed)) {
    return { base: trimmed.replace(PAPER_1_RE, '').trim(), paper: 1 };
  }
  if (PAPER_2_RE.test(trimmed)) {
    return { base: trimmed.replace(PAPER_2_RE, '').trim(), paper: 2 };
  }
  return { base: trimmed, paper: null };
}

function getMinPassPct(rules: GradeRuleItem[]): number {
  const passing = rules.filter((r) => r.point > 0 && r.grade !== 'F');
  if (passing.length === 0) return 33;
  return Math.min(...passing.map((r) => r.minPct));
}

function gradeFromRules(pct: number, rules: GradeRuleItem[]): { grade: string; gpa: number; passed: boolean } {
  const sorted = [...rules].sort((a, b) => b.minPct - a.minPct);
  for (const r of sorted) {
    if (pct >= r.minPct) {
      return { grade: r.grade, gpa: r.point, passed: r.point > 0 && r.grade !== 'F' };
    }
  }
  return { grade: 'F', gpa: 0, passed: false };
}

function letterGradeFromGpa(gpa: number, rules: GradeRuleItem[], passed: boolean): string {
  if (!passed || gpa <= 0) return 'F';
  const sorted = [...rules].sort((a, b) => b.point - a.point);
  for (const r of sorted) {
    if (r.point > 0 && gpa >= r.point - 1e-6) {
      return r.grade;
    }
  }
  const lowestPass = sorted.filter((r) => r.point > 0).pop();
  return lowestPass ? lowestPass.grade : 'D';
}

export function buildCombinedDisplayRows(
  subjectRows: Array<{ col: ExamResultSubjectCol; sub: ExamStudentSubjectBreakdown }>,
  gradeRules: GradeRuleItem[],
  enabled: boolean
): SubjectDisplayRow[] {
  if (!enabled) {
    return subjectRows.map((x) => ({ col: x.col, sub: x.sub }));
  }

  const passMinPct = getMinPassPct(gradeRules);
  const out: SubjectDisplayRow[] = [];
  const used = new Set<number>();

  for (let i = 0; i < subjectRows.length; i += 1) {
    if (used.has(i)) continue;
    const item = subjectRows[i];
    const parsed = stripPaperSuffix(item.col.subjectName);
    if (parsed.paper !== 1) {
      out.push({ col: item.col, sub: item.sub });
      used.add(i);
      continue;
    }

    // Look for matching 2nd paper
    const baseLower = parsed.base.toLowerCase();
    let partnerIdx = -1;
    for (let j = i + 1; j < subjectRows.length; j += 1) {
      if (used.has(j)) continue;
      const cand = stripPaperSuffix(subjectRows[j].col.subjectName);
      if (cand.paper === 2 && cand.base.toLowerCase() === baseLower) {
        partnerIdx = j;
        break;
      }
    }

    if (partnerIdx === -1) {
      out.push({ col: item.col, sub: item.sub });
      used.add(i);
      continue;
    }

    const p2 = subjectRows[partnerIdx];
    const p1Full = item.sub.fullMarks || item.col.fullMarks;
    const p2Full = p2.sub.fullMarks || p2.col.fullMarks;
    const fullTotal = p1Full + p2Full;
    const p1Total = item.sub.absent ? 0 : item.sub.total;
    const p2Total = p2.sub.absent ? 0 : p2.sub.total;
    const combTotal = p1Total + p2Total;
    const absentAll = item.sub.absent && p2.sub.absent;
    const anyPaperAbsent = item.sub.absent || p2.sub.absent;
    const p1Passed = !item.sub.absent && item.sub.passed;
    const p2Passed = !p2.sub.absent && p2.sub.passed;
    const pct = fullTotal > 0 ? (combTotal / fullTotal) * 100 : 0;

    // Strict combined pass rule:
    // Both papers must pass individually (no absent paper) AND combined total must meet pass threshold (e.g. 66/200).
    let grade = 'F';
    let gpa = 0;
    let passed = false;
    let failedReason: 'absent' | 'paper_fail' | 'total_fail' | undefined;

    if (absentAll) {
      grade = 'AB';
      gpa = 0;
      passed = false;
      failedReason = 'absent';
    } else if (!p1Passed || !p2Passed || anyPaperAbsent) {
      grade = 'F';
      gpa = 0;
      passed = false;
      failedReason = 'paper_fail';
    } else if (pct < passMinPct) {
      grade = 'F';
      gpa = 0;
      passed = false;
      failedReason = 'total_fail';
    } else {
      const res = gradeFromRules(pct, gradeRules);
      grade = res.grade;
      gpa = res.gpa;
      passed = res.passed;
      if (!passed) failedReason = 'total_fail';
    }

    const isOptional = Boolean(
      item.sub.fourthSubject ||
        item.col.subjectType === 'Optional (4th)' ||
        p2.sub.fourthSubject ||
        p2.col.subjectType === 'Optional (4th)'
    );

    const combined = {
      total: combTotal,
      fullMarks: fullTotal,
      p1Total,
      p2Total,
      p1Absent: item.sub.absent,
      p2Absent: p2.sub.absent,
      p1Passed,
      p2Passed,
      grade,
      gpa,
      passed,
      absentAll,
      isOptional,
      failedReason,
    };
    const groupKey = `comb_${item.col.subjectId}_${p2.col.subjectId}`;

    out.push({
      col: item.col,
      sub: item.sub,
      groupKey,
      groupLabel: parsed.base,
      paperIndex: 0,
      combined,
    });
    out.push({
      col: p2.col,
      sub: p2.sub,
      groupKey,
      groupLabel: parsed.base,
      paperIndex: 1,
      combined,
    });
    used.add(i);
    used.add(partnerIdx);
  }
  return out;
}

export function computeHighestCombinedByGroup(
  resultDoc: ExamResultDoc
): Record<string, number> {
  const highestByGroup: Record<string, number> = {};
  const cols = resultDoc.subjectColumns;

  // Identify paired 1st/2nd column indices matching buildCombinedDisplayRows
  const used = new Set<number>();
  const pairs: Array<{ groupKey: string; id1: string; id2: string }> = [];
  for (let i = 0; i < cols.length; i += 1) {
    if (used.has(i)) continue;
    const p1 = stripPaperSuffix(cols[i].subjectName);
    if (p1.paper !== 1) continue;
    const baseLower = p1.base.toLowerCase();
    for (let j = i + 1; j < cols.length; j += 1) {
      if (used.has(j)) continue;
      const p2 = stripPaperSuffix(cols[j].subjectName);
      if (p2.paper === 2 && p2.base.toLowerCase() === baseLower) {
        pairs.push({
          groupKey: `comb_${cols[i].subjectId}_${cols[j].subjectId}`,
          id1: cols[i].subjectId,
          id2: cols[j].subjectId,
        });
        used.add(i);
        used.add(j);
        break;
      }
    }
  }

  for (const pair of pairs) {
    let max = 0;
    for (const r of resultDoc.rows) {
      const s1 = r.subjects[pair.id1];
      const s2 = r.subjects[pair.id2];
      if (!s1 || !s2) continue;
      if (s1.absent && s2.absent) continue;
      const total = (s1.absent ? 0 : s1.total) + (s2.absent ? 0 : s2.total);
      if (total > max) max = total;
    }
    highestByGroup[pair.groupKey] = max;
  }

  return highestByGroup;
}

export interface CombinedOverallSummary {
  hasCombined: boolean;
  gpa: number;
  gpaWithoutOptional: number | null;
  letterGrade: string;
  passed: boolean;
  hasOptional: boolean;
  failedNames: string[];
  absentNames: string[];
}

export function computeCombinedOverallSummary(
  displayRows: SubjectDisplayRow[],
  gradeRules: GradeRuleItem[],
  gradingScale: 'gpa5' | 'cgpa4' | string
): CombinedOverallSummary {
  const maxScale = gradingScale === 'cgpa4' ? 4.0 : 5.0;
  let mainGpaSum = 0;
  let mainCount = 0;
  let optionalBonus = 0;
  let hasOptional = false;
  let mainFailed = false;
  let hasCombined = false;
  const failedNames: string[] = [];
  const absentNames: string[] = [];

  for (const item of displayRows) {
    if (item.combined) {
      hasCombined = true;
      if (item.paperIndex !== 0) continue; // Count pair once
      const c = item.combined;
      const label = item.groupLabel || item.col.subjectName;
      if (c.isOptional) {
        hasOptional = true;
        if (c.passed && c.gpa > 2) optionalBonus += c.gpa - 2;
      } else {
        mainCount += 1;
        mainGpaSum += c.gpa;
        if (!c.passed || c.absentAll) {
          mainFailed = true;
          if (c.absentAll) absentNames.push(label);
          else failedNames.push(label);
        }
      }
      continue;
    }

    const { col, sub } = item;
    const isOpt = Boolean(sub.fourthSubject || col.subjectType === 'Optional (4th)');
    if (isOpt) {
      hasOptional = true;
      if (!sub.absent && sub.passed && sub.gpa > 2) {
        optionalBonus += sub.gpa - 2;
      }
    } else {
      mainCount += 1;
      mainGpaSum += sub.gpa;
      if (sub.absent) {
        mainFailed = true;
        absentNames.push(col.subjectName);
      } else if (!sub.passed) {
        mainFailed = true;
        failedNames.push(col.subjectName);
      }
    }
  }

  const passed = !mainFailed && mainCount > 0;
  const rawWithoutOpt = mainCount > 0 ? mainGpaSum / mainCount : 0;
  const rawWithOpt = mainCount > 0 ? Math.min(maxScale, (mainGpaSum + optionalBonus) / mainCount) : 0;
  const gpa = passed ? Number(rawWithOpt.toFixed(2)) : 0;
  const gpaWithoutOptional =
    hasOptional && mainCount > 0 ? (passed ? Number(rawWithoutOpt.toFixed(2)) : 0) : null;
  const letterGrade = letterGradeFromGpa(gpa, gradeRules, passed);

  return {
    hasCombined,
    gpa,
    gpaWithoutOptional,
    letterGrade,
    passed,
    hasOptional,
    failedNames,
    absentNames,
  };
}

// -------------------- Institute Digital Signatures & Seal --------------------
export interface TranscriptAssets {
  teacherSignUrl?: string;
  controllerSignUrl?: string;
  principalSignUrl?: string;
  officialSealUrl?: string;
  addressBn?: string;
  principalNameBn?: string;
}

function assetsKey(instituteId: string): string {
  return `ip_transcript_assets_v1_${instituteId}`;
}

export function loadTranscriptAssets(instituteId: string): TranscriptAssets {
  try {
    const raw = window.localStorage.getItem(assetsKey(instituteId));
    if (!raw) return {};
    return JSON.parse(raw) as TranscriptAssets;
  } catch {
    return {};
  }
}

export function saveTranscriptAssets(instituteId: string, assets: TranscriptAssets): void {
  try {
    window.localStorage.setItem(assetsKey(instituteId), JSON.stringify(assets));
  } catch {
    // Ignore storage quota issues
  }
}

export async function compressSignatureImage(
  file: File,
  maxWidth = 320,
  maxHeight = 130
): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = dataUrl;
  });

  const ratio = Math.min(1, maxWidth / img.width, maxHeight / img.height);
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  // Preserve PNG transparency for signatures and seals
  return canvas.toDataURL('image/png', 0.92);
}

// -------------------- Per-Student Conduct Ratings --------------------
export const CONDUCT_OPTIONS = [
  'Excellent',
  'Very Good',
  'Good',
  'Satisfactory',
  'Needs Improvement',
] as const;

export type ConductRating = (typeof CONDUCT_OPTIONS)[number] | '';

function conductKey(instituteId: string, resultId: string): string {
  return `ip_transcript_conduct_v1_${instituteId}_${resultId}`;
}

export function loadConductMap(
  instituteId: string,
  resultId: string
): Record<string, ConductRating> {
  try {
    const raw = window.localStorage.getItem(conductKey(instituteId, resultId));
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, ConductRating>;
  } catch {
    return {};
  }
}

export function saveConductMap(
  instituteId: string,
  resultId: string,
  map: Record<string, ConductRating>
): void {
  try {
    window.localStorage.setItem(conductKey(instituteId, resultId), JSON.stringify(map));
  } catch {
    // Ignore
  }
}
