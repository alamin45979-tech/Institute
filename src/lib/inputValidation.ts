/**
 * Portal-wide input sanitization, validation, and English-to-Bangla name transliteration utilities.
 */

const PHONE_REGEX_11 = /^\d{11}$/;
const ANY_DIGIT_REGEX = /[0-9\u09E6-\u09EF]/;
const BANGLA_CHAR_REGEX = /[\u0980-\u09FF]/;

/** Keep only ASCII digits (0-9) and cap length to 11 for mobile numbers. */
export function sanitizePhoneInput(raw: string): string {
  return String(raw ?? '').replace(/\D/g, '').slice(0, 11);
}

/** True iff value is strictly 11 ASCII digits (no letters, spaces, or symbols). */
export function isValidPhone11(raw: string): boolean {
  return PHONE_REGEX_11.test(String(raw ?? '').trim());
}

/** Keep only ASCII digits (0-9) for integer-only fields such as roll numbers, student IDs, etc. */
export function sanitizeDigitsOnly(raw: string, maxLength?: number): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return typeof maxLength === 'number' ? digits.slice(0, maxLength) : digits;
}

/**
 * Strip ASCII (0-9) and Bangla (০-৯) digits from pure name fields while allowing
 * English & Bangla letters, spaces, dots, hyphens, and apostrophes.
 */
export function sanitizeNameOnly(raw: string): string {
  return String(raw ?? '').replace(/[0-9\u09E6-\u09EF]/g, '');
}

/** True iff a string contains any ASCII (0-9) or Bangla (০-৯) digit. */
export function hasDigitsInName(raw: string): boolean {
  return ANY_DIGIT_REGEX.test(String(raw ?? ''));
}

/** Common Bangladeshi name dictionary for natural, accurate English -> Bangla transliteration. */
const BN_NAME_DICT: Record<string, string> = {
  md: 'মোঃ',
  'md.': 'মোঃ',
  mohd: 'মোঃ',
  'mohd.': 'মোঃ',
  mst: 'মোসাঃ',
  'mst.': 'মোসাঃ',
  miss: 'মিস',
  mrs: 'মিসেস',
  'mrs.': 'মিসেস',
  mr: 'মিঃ',
  'mr.': 'মিঃ',
  sk: 'শেখ',
  'sk.': 'শেখ',
  syed: 'সৈয়দ',
  syeda: 'সৈয়দা',
  syeed: 'সৈয়দ',
  mohammad: 'মোহাম্মদ',
  mohammed: 'মোহাম্মদ',
  muhammad: 'মুহাম্মদ',
  muhammed: 'মুহাম্মদ',
  mahammad: 'মোহাম্মদ',
  abdul: 'আব্দুল',
  abdullah: 'আব্দুল্লাহ',
  abdur: 'আব্দুর',
  abdus: 'আব্দুস',
  abul: 'আবুল',
  abus: 'আবুস',
  abu: 'আবু',
  al: 'আল',
  ahmed: 'আহমেদ',
  ahmad: 'আহমদ',
  ahammed: 'আহাম্মদ',
  ahamed: 'আহামেদ',
  rahman: 'রহমান',
  rahaman: 'রহমান',
  rahim: 'রহিম',
  rohim: 'রহিম',
  karim: 'করিম',
  korim: 'করিম',
  hossain: 'হোসেন',
  hossen: 'হোসেন',
  hossan: 'হোসেন',
  husain: 'হুসাইন',
  hussain: 'হুসাইন',
  hasan: 'হাসান',
  hassan: 'হাসান',
  hasnat: 'হাসনাত',
  islam: 'ইসলাম',
  alam: 'আলম',
  alom: 'আলম',
  alamin: 'আলামিন',
  'al-amin': 'আল-আমিন',
  amin: 'আমিন',
  aminul: 'আমিনুল',
  amir: 'আমির',
  amirul: 'আমিরুল',
  ali: 'আলী',
  khan: 'খান',
  khanam: 'খানম',
  khanom: 'খানম',
  begum: 'বেগম',
  akter: 'আক্তার',
  akhter: 'আখতার',
  akhtar: 'আখতার',
  aktar: 'আক্তার',
  khatun: 'খাতুন',
  khatoon: 'খাতুন',
  jahan: 'জাহান',
  sultana: 'সুলতানা',
  sultan: 'সুলতান',
  parvin: 'পারভীন',
  parveen: 'পারভীন',
  parbin: 'পারভীন',
  fatema: 'ফাতেমা',
  fatima: 'ফাতিমা',
  ayesha: 'আয়েশা',
  aisha: 'আইশা',
  asha: 'আশা',
  asma: 'আসমা',
  samia: 'সামিয়া',
  sadia: 'সাদিয়া',
  sadiya: 'সাদিয়া',
  sumaiya: 'সুমাইয়া',
  sumaya: 'সুমাইয়া',
  sumona: 'সুমনা',
  sumon: 'সুমন',
  nusrat: 'নুসরাত',
  mim: 'মিম',
  tania: 'তানিয়া',
  taniya: 'তানিয়া',
  riya: 'রিয়া',
  priya: 'প্রিয়া',
  farhana: 'ফারহানা',
  farjana: 'ফারজানা',
  farzana: 'ফারজানা',
  tasnim: 'তাসনিম',
  taslima: 'তাসলিমা',
  jannat: 'জান্নাত',
  jannatul: 'জান্নাতুল',
  ferdous: 'ফেরদৌস',
  ferdousi: 'ফেরদৌসী',
  firoz: 'ফিরোজ',
  firoza: 'ফিরোজা',
  faruk: 'ফারুক',
  farooq: 'ফারুক',
  faruque: 'ফারুক',
  kamal: 'কামাল',
  kamrul: 'কামরুল',
  jamal: 'জামাল',
  jalal: 'জালাল',
  jashim: 'জসিম',
  jasim: 'জসিম',
  sohel: 'সোহেল',
  shohel: 'সোহেল',
  sohag: 'সোহাগ',
  shohag: 'সোহাগ',
  rasel: 'রাসেল',
  rassel: 'রাসেল',
  rakib: 'রাকিব',
  rakibul: 'রাকিবুল',
  sajib: 'সজীব',
  sajeeb: 'সজীব',
  sajid: 'সাজিদ',
  sajjad: 'সাজ্জাদ',
  tanvir: 'তানভীর',
  tanveer: 'তানভীর',
  tanmoy: 'তন্ময়',
  sakib: 'সাকিব',
  shakib: 'শাকিব',
  tamim: 'তামিম',
  mehedi: 'মেহেদী',
  mahadi: 'মাহাদী',
  mahmud: 'মাহমুদ',
  mahmudul: 'মাহমুদুল',
  ashik: 'আশিক',
  ashiq: 'আশিক',
  ashraf: 'আশরাফ',
  ashraful: 'আশরাফুল',
  arif: 'আরিফ',
  ariful: 'আরিফুল',
  asif: 'আসিফ',
  imran: 'ইমরান',
  tarek: 'তারেক',
  tariq: 'তারিক',
  tariqul: 'তারিকুল',
  mamun: 'মামুন',
  masud: 'মাসুদ',
  masum: 'মাসুম',
  mizan: 'মিজান',
  mizanur: 'মিজানুর',
  monir: 'মনির',
  monirul: 'মনিরুল',
  monira: 'মনিরা',
  mostafa: 'মোস্তফা',
  mustafa: 'মুস্তাফা',
  mujib: 'মুজিব',
  mujibur: 'মুজিবুর',
  mukul: 'মুকুল',
  nasir: 'নাসির',
  nasirul: 'নাসিরুল',
  nasima: 'নাসিমা',
  nazmul: 'নাজমুল',
  nazrul: 'নজরুল',
  nazma: 'নাজমা',
  nahar: 'নাহার',
  nargis: 'নার্গিস',
  noor: 'নূর',
  nur: 'নূর',
  nurul: 'নূরুল',
  nurjahan: 'নূরজাহান',
  aziz: 'আজিজ',
  azizul: 'আজিজুল',
  azizur: 'আজিজুর',
  bashar: 'বাশার',
  bashir: 'বশির',
  habib: 'হাবিব',
  habibur: 'হাবিবুর',
  halim: 'হালিম',
  halima: 'হালিমা',
  hakim: 'হাকিম',
  hamid: 'হামিদ',
  harun: 'হারুন',
  harunur: 'হারুনুর',
  iqbal: 'ইকবাল',
  ismail: 'ইসমাইল',
  ibrahim: 'ইব্রাহিম',
  idris: 'ইদ্রিস',
  ilyas: 'ইলিয়াস',
  jahangir: 'জাহাঙ্গীর',
  jahanara: 'জাহানারা',
  kabir: 'কবির',
  kader: 'কাদের',
  kalam: 'কালাম',
  khaled: 'খালেদ',
  khaleda: 'খালেদা',
  khairul: 'খাইরুল',
  khorshed: 'খোরশেদ',
  latif: 'লতিফ',
  lutfur: 'লুৎফর',
  lutfor: 'লুৎফর',
  majid: 'মজিদ',
  malek: 'মালেক',
  manik: 'মানিক',
  matin: 'মতিন',
  minhaz: 'মিনহাজ',
  mobarak: 'মোবারক',
  mofiz: 'মফিজ',
  mofizul: 'মফিজুল',
  morshed: 'মোরশেদ',
  motaaleb: 'মোতালেব',
  motaleb: 'মোতালেব',
  mosharraf: 'মোশাররফ',
  mosharef: 'মোশারফ',
  mozammel: 'মোজাম্মেল',
  naim: 'নাঈম',
  nayeem: 'নাঈম',
  nayem: 'নায়েম',
  nibash: 'নিবাশ',
  nijam: 'নিজাম',
  nizam: 'নিজাম',
  nizamuddin: 'নিজামুদ্দিন',
  omar: 'ওমর',
  osman: 'ওসমান',
  pavel: 'পাভেল',
  polash: 'পলাশ',
  palash: 'পলাশ',
  rafiq: 'রফিক',
  rafiqul: 'রফিকুল',
  raju: 'রাজু',
  rana: 'রানা',
  rashed: 'রাশেদ',
  rashid: 'রশিদ',
  rashida: 'রশিদা',
  razzak: 'রাজ্জাক',
  razzaq: 'রাজ্জাক',
  reza: 'রেজা',
  rezaul: 'রেজাউল',
  riaz: 'রিয়াজ',
  ripon: 'রিপন',
  robin: 'রবিন',
  robiul: 'রবিউল',
  rofiq: 'রফিক',
  roksana: 'রোকসানা',
  rokeya: 'রোকেয়া',
  rowson: 'রওশন',
  raushan: 'রওশন',
  roshan: 'রওশন',
  rubel: 'রুবেল',
  rubina: 'রুবিনা',
  ruh: 'রুহ',
  ruhul: 'রুহুল',
  sabina: 'সাবিনা',
  sabuj: 'সবুজ',
  sadek: 'সাদেক',
  sadiq: 'সাদিক',
  salam: 'সালাম',
  salahuddin: 'সালাহউদ্দিন',
  salim: 'সেলিম',
  selim: 'সেলিম',
  salma: 'সালমা',
  salman: 'সালমান',
  sami: 'সামি',
  samiul: 'সামিউল',
  sanjida: 'সানজিদা',
  sarwar: 'সারোয়ার',
  saiful: 'সাইফুল',
  saidul: 'সাইদুল',
  sajibul: 'সজীবুল',
  shah: 'শাহ',
  shahed: 'শাহেদ',
  shahid: 'শহীদ',
  shahidul: 'শহীদুল',
  shahadat: 'শাহাদাত',
  shahin: 'শাহীন',
  shahinur: 'শাহীনুর',
  shahnaz: 'শাহনাজ',
  shafi: 'শফি',
  shafiq: 'শফিক',
  shafiqul: 'শফিকুল',
  shamsul: 'শামসুল',
  shamsur: 'শামসুর',
  shamim: 'শামীম',
  shamima: 'শামীমা',
  sharif: 'শরীফ',
  shariful: 'শরীফুল',
  sharmin: 'শারমিন',
  shirin: 'শিরিন',
  shipon: 'শিপন',
  shihab: 'শিহাব',
  siddik: 'সিদ্দিক',
  siddique: 'সিদ্দিক',
  siraj: 'সিরাজ',
  sirajul: 'সিরাজুল',
  sojib: 'সজীব',
  sujon: 'সুজন',
  sujan: 'সুজন',
  suman: 'সুমন',
  sufia: 'সুফিয়া',
  suraiya: 'সুরাইয়া',
  taher: 'তাহের',
  tahera: 'তাহেরা',
  tahmina: 'তাহমিনা',
  tanjina: 'তানজিনা',
  tanjim: 'তানজিম',
  tawhid: 'তাওহীদ',
  towhid: 'তৌহিদ',
  tuhin: 'তুহিন',
  uddin: 'উদ্দিন',
  ullah: 'উল্লাহ',
  ulla: 'উল্লা',
  usman: 'উসমান',
  wahid: 'ওয়াহিদ',
  wali: 'ওয়ালী',
  yakub: 'ইয়াকুব',
  yasmin: 'ইয়াসমিন',
  yasin: 'ইয়াসিন',
  yousuf: 'ইউসুফ',
  yusuf: 'ইউসুফ',
  zahid: 'জাহিদ',
  zahidul: 'জাহিদুল',
  zakir: 'জাকির',
  zaman: 'জামান',
  zia: 'জিয়া',
  ziaur: 'জিয়াউর',
  zohra: 'জোহরা',
  zubayer: 'জুবায়ের',
  jubayer: 'জুবায়ের',
  // Common surnames & titles
  chowdhury: 'চৌধুরী',
  choudhury: 'চৌধুরী',
  sheikh: 'শেখ',
  mia: 'মিয়া',
  miah: 'মিয়া',
  miya: 'মিয়া',
  talukder: 'তালুকদার',
  talukdar: 'তালুকদার',
  majumder: 'মজুমদার',
  majumdar: 'মজুমদার',
  sikder: 'সিকদার',
  sikdar: 'সিকদার',
  bepari: 'বেপারী',
  halder: 'হালদার',
  haldar: 'হালদার',
  sarkar: 'সরকার',
  sarker: 'সরকার',
  biswas: 'বিশ্বাস',
  mondal: 'মণ্ডল',
  mondol: 'মণ্ডল',
  barman: 'বর্মন',
  chakraborty: 'চক্রবর্তী',
  banerjee: 'ব্যানার্জী',
  mukherjee: 'মুখার্জী',
  bhattacharya: 'ভট্টাচার্য',
  roy: 'রায়',
  ray: 'রায়',
  das: 'দাস',
  sen: 'সেন',
  pal: 'পাল',
  paul: 'পাল',
  saha: 'সাহা',
  ghosh: 'ঘোষ',
  dutta: 'দত্ত',
  deb: 'দেব',
  de: 'দে',
  bose: 'বোস',
  nath: 'নাথ',
  karmakar: 'কর্মকার',
  patwari: 'পাটোয়ারী',
  patwary: 'পাটোয়ারী',
  bhuiyan: 'ভূঁইয়া',
  bhuyan: 'ভূঁইয়া',
  gazi: 'গাজী',
  munshi: 'মুন্সী',
  molla: 'মোল্লা',
  mollah: 'মোল্লা',
  kazi: 'কাজী',
  pramanik: 'প্রামাণিক',
  fakir: 'ফকির',
  howlader: 'হাওলাদার',
  hawladar: 'হাওলাদার',
  mridha: 'মৃধা',
  sarder: 'সর্দার',
  sardar: 'সর্দার',
  huda: 'হুদা',
  bari: 'বারী',
  haque: 'হক',
  hoque: 'হক',
  khandaker: 'খন্দকার',
  khondokar: 'খন্দকার',
  khondker: 'খন্দকার',
  matubbar: 'মাতুব্বর',
  tarafder: 'তরফদার',
  // More popular female names
  amena: 'আমেনা',
  amina: 'আমিনা',
  bithi: 'বীথি',
  bristy: 'বৃষ্টি',
  bristi: 'বৃষ্টি',
  dalia: 'ডালিয়া',
  dilruba: 'দিলরুবা',
  hasina: 'হাসিনা',
  jhorna: 'ঝর্ণা',
  jorina: 'জরিনা',
  jyoti: 'জ্যোতি',
  keya: 'কেয়া',
  kulsum: 'কুলসুম',
  laboni: 'লাবণী',
  laila: 'লায়লা',
  lata: 'লতা',
  marium: 'মরিয়ম',
  mariam: 'মরিয়ম',
  moriam: 'মরিয়ম',
  momena: 'মোমেনা',
  mousumi: 'মৌসুমী',
  mukta: 'মুক্তা',
  nila: 'নীলা',
  panna: 'পান্না',
  parul: 'পারুল',
  poly: 'পলি',
  puja: 'পূজা',
  rani: 'রাণী',
  rekha: 'রেখা',
  rina: 'রীনা',
  ritu: 'ঋতু',
  roma: 'রোমা',
  ruma: 'রুমা',
  rupa: 'রূপা',
  sahana: 'সাহানা',
  sajeda: 'সাজেদা',
  sakila: 'সাকিলা',
  shakila: 'শাকিলা',
  shabnam: 'শবনম',
  shapla: 'শাপলা',
  shefali: 'শেফালী',
  sheuli: 'শিউলি',
  shikha: 'শিখা',
  shilpi: 'শিল্পী',
  shumi: 'সুমি',
  sonali: 'সোনালী',
  tuli: 'তুলি',
  tumpa: 'টুম্পা',
  uma: 'উমা',
  zakia: 'জাকিয়া',
  babul: 'বাবুল',
  babu: 'বাবু',
  liton: 'লিটন',
  shipu: 'শিপু',
  taposh: 'তাপস',
  uttam: 'উত্তম',
  anwar: 'আনোয়ার',
  anowar: 'আনোয়ার',
  delwar: 'দেলোয়ার',
  delowar: 'দেলোয়ার',
  sarowar: 'সারোয়ার',
  monowar: 'মনোয়ার',
  sanowar: 'সানোয়ার',
  akteruzzaman: 'আক্তারুজ্জামান',
  akhteruzzaman: 'আখতারুজ্জামান',
  kamruzzaman: 'কামরুজ্জামান',
  mahbub: 'মাহবুব',
  mahbubur: 'মাহবুবুর',
  mahbubul: 'মাহবুবুল',
};

const VOWEL_INDEP: Array<[string, string]> = [
  ['oi', 'ঐ'],
  ['ou', 'ঔ'],
  ['ai', 'আই'],
  ['au', 'আউ'],
  ['ee', 'ঈ'],
  ['oo', 'উ'],
  ['aa', 'আ'],
  ['a', 'আ'],
  ['e', 'এ'],
  ['i', 'ই'],
  ['o', 'ও'],
  ['u', 'উ'],
  ['y', 'ই'],
];

const VOWEL_MATRA: Array<[string, string]> = [
  ['oi', 'ৈ'],
  ['ou', 'ৌ'],
  ['ai', 'াই'],
  ['au', 'াউ'],
  ['ee', 'ী'],
  ['oo', 'ু'],
  ['aa', 'া'],
  ['a', 'া'],
  ['e', 'ে'],
  ['i', 'ি'],
  ['o', 'ো'],
  ['u', 'ু'],
  ['y', 'ি'],
];

const CONSONANTS: Array<[string, string]> = [
  ['chh', 'ছ'],
  ['kh', 'খ'],
  ['gh', 'ঘ'],
  ['ch', 'চ'],
  ['jh', 'ঝ'],
  ['th', 'থ'],
  ['dh', 'ধ'],
  ['ph', 'ফ'],
  ['bh', 'ভ'],
  ['sh', 'শ'],
  ['ng', 'ং'],
  ['ck', 'ক'],
  ['qu', 'কু'],
  ['k', 'ক'],
  ['q', 'ক'],
  ['g', 'গ'],
  ['c', 'ক'],
  ['j', 'জ'],
  ['z', 'জ'],
  ['t', 'ত'],
  ['d', 'দ'],
  ['n', 'ন'],
  ['p', 'প'],
  ['f', 'ফ'],
  ['b', 'ব'],
  ['v', 'ভ'],
  ['m', 'ম'],
  ['r', 'র'],
  ['l', 'ল'],
  ['s', 'স'],
  ['h', 'হ'],
  ['w', 'ও'],
  ['x', 'ক্স'],
  ['y', 'য়'],
];

function matchPrefix(str: string, pos: number, table: Array<[string, string]>): [string, number] | null {
  for (const [en, bn] of table) {
    if (str.startsWith(en, pos)) {
      return [bn, en.length];
    }
  }
  return null;
}

function transliterateWordFallback(word: string): string {
  const s = word.toLowerCase();
  if (!s) return '';
  if (BANGLA_CHAR_REGEX.test(word)) return word;

  let out = '';
  let i = 0;
  let lastWasConsonant = false;

  while (i < s.length) {
    // Handle trailing dot or punctuation cleanly
    const ch = s[i];
    if (!/[a-z]/.test(ch)) {
      out += word[i];
      i += 1;
      lastWasConsonant = false;
      continue;
    }

    // Consonant match first
    const cons = matchPrefix(s, i, CONSONANTS);
    if (cons) {
      out += cons[0];
      i += cons[1];
      lastWasConsonant = true;

      // Immediately check vowel matra after consonant
      const vow = matchPrefix(s, i, VOWEL_MATRA);
      if (vow) {
        // Avoid redundant 'ো' for single 'o' between consonants? Keep it natural:
        out += vow[0];
        i += vow[1];
        lastWasConsonant = false;
      }
      continue;
    }

    // Standalone vowel
    const indVow = matchPrefix(s, i, lastWasConsonant ? VOWEL_MATRA : VOWEL_INDEP);
    if (indVow) {
      out += indVow[0];
      i += indVow[1];
      lastWasConsonant = false;
      continue;
    }

    out += ch;
    i += 1;
    lastWasConsonant = false;
  }

  return out;
}

/**
 * Convert an English person name (e.g. "Md. Rahim Uddin") into natural Bangla script
 * ("মোঃ রহিম উদ্দিন"). If the input already contains Bangla characters, preserves them.
 */
export function transliterateEnToBn(input: string): string {
  const raw = String(input ?? '').trim();
  if (!raw) return '';

  return raw
    .split(/(\s+)/)
    .map((token) => {
      if (!token.trim()) return token;
      if (BANGLA_CHAR_REGEX.test(token)) return token;
      const lower = token.toLowerCase();
      if (BN_NAME_DICT[lower]) return BN_NAME_DICT[lower];
      const stripped = lower.replace(/\.+$/, '');
      if (stripped && BN_NAME_DICT[stripped]) {
        return BN_NAME_DICT[stripped];
      }
      // Handle hyphenated names (e.g. "Al-Amin")
      if (token.includes('-')) {
        return token
          .split('-')
          .map((part) => {
            const pLow = part.toLowerCase();
            return BN_NAME_DICT[pLow] || transliterateWordFallback(part);
          })
          .join('-');
      }
      return transliterateWordFallback(token);
    })
    .join('');
}
