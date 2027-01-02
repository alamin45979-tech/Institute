import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CheckCircle2, Layers, Sparkles, X } from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  STUDENT_LIST_PRESETS,
  consumeReportDrilldown,
  formatOfficialReportDate,
  loadSharedReportFilter,
  saveSharedReportFilter,
  translateReportValueToBn,
  type StudentReportScreenId,
} from '../lib/studentReportShared';
import { formatDobLocalized, localizeDigits } from '../lib/transcriptUtils';
import { transliterateEnToBn } from '../lib/inputValidation';
import { StudentReportTabsBar } from './StudentReportTabsBar';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  Institute,
  StudentRecord,
} from '../types/portal';

interface StudentListReportPageProps {
  institute: Institute;
  masterConfig: AcademicMasterPayload;
  mappingsConfig?: ClassMappingsPayload;
  students: StudentRecord[];
  onSwitchTab?: (screen: StudentReportScreenId) => void;
}

type QuickListChip = 'all' | 'active' | 'inactive' | 'no-photo' | 'no-phone';

interface SelectOption {
  value: string;
  label: string;
}

interface ListColumnDef {
  key: string;
  label: string;
  minWidth: string;
  defaultSelected?: boolean;
  isPhoto?: boolean;
  isName?: boolean;
  getValue: (s: StudentRecord) => string;
}

const ROWS_OPTIONS: SelectOption[] = [
  { value: '10', label: '10' },
  { value: '15', label: '15' },
  { value: '25', label: '25' },
  { value: '50', label: '50' },
  { value: '100', label: '100' },
];

const ALL_COLUMNS: ListColumnDef[] = [
  {
    key: 'photoUrl',
    label: 'Profile Photo',
    minWidth: '110px',
    isPhoto: true,
    getValue: (s) => (s.photoUrl || '').trim(),
  },
  {
    key: 'studentCode',
    label: 'Student ID',
    minWidth: '150px',
    defaultSelected: true,
    getValue: (s) => (s.studentCode || '').trim(),
  },
  {
    key: 'name',
    label: 'Student Name',
    minWidth: '220px',
    defaultSelected: true,
    isName: true,
    getValue: (s) => (s.name || '').trim(),
  },
  {
    key: 'nameBn',
    label: 'Student Name (Bangla)',
    minWidth: '220px',
    getValue: (s) => (s.nameBn || '').trim(),
  },
  {
    key: 'roll',
    label: 'Class Roll',
    minWidth: '120px',
    defaultSelected: true,
    getValue: (s) => (s.roll || '').trim(),
  },
  {
    key: 'className',
    label: 'Class',
    minWidth: '120px',
    getValue: (s) => (s.className || '').trim(),
  },
  {
    key: 'shift',
    label: 'Shift',
    minWidth: '110px',
    getValue: (s) => (s.shift || '').trim(),
  },
  {
    key: 'section',
    label: 'Section',
    minWidth: '110px',
    getValue: (s) => (s.section || '').trim(),
  },
  {
    key: 'gender',
    label: 'Gender',
    minWidth: '100px',
    defaultSelected: true,
    getValue: (s) => (s.gender || '').trim(),
  },
  {
    key: 'religion',
    label: 'Religion',
    minWidth: '120px',
    defaultSelected: true,
    getValue: (s) => (s.religion || '').trim(),
  },
  {
    key: 'bloodGroup',
    label: 'Blood Group',
    minWidth: '160px',
    defaultSelected: true,
    getValue: (s) => (s.bloodGroup || '').trim(),
  },
  {
    key: 'dateOfBirth',
    label: 'Date of Birth',
    minWidth: '140px',
    defaultSelected: true,
    getValue: (s) => (s.dateOfBirth || '').trim(),
  },
  {
    key: 'fatherName',
    label: 'Father Name',
    minWidth: '220px',
    defaultSelected: true,
    getValue: (s) => (s.fatherName || '').trim(),
  },
  {
    key: 'fatherNameBn',
    label: 'Father Name (Bangla)',
    minWidth: '220px',
    getValue: (s) => (s.fatherNameBn || '').trim(),
  },
  {
    key: 'motherName',
    label: 'Mother Name',
    minWidth: '220px',
    defaultSelected: true,
    getValue: (s) => (s.motherName || '').trim(),
  },
  {
    key: 'motherNameBn',
    label: 'Mother Name (Bangla)',
    minWidth: '220px',
    getValue: (s) => (s.motherNameBn || '').trim(),
  },
  {
    key: 'guardianPhone',
    label: 'Guardian Contact',
    minWidth: '160px',
    defaultSelected: true,
    getValue: (s) => (s.guardianPhone || '').trim(),
  },
  {
    key: 'guardianName',
    label: 'Guardian Name',
    minWidth: '200px',
    getValue: (s) => (s.guardianName || '').trim(),
  },
  {
    key: 'guardianRelationship',
    label: 'Guardian Relationship',
    minWidth: '170px',
    getValue: (s) => (s.guardianRelationship || '').trim(),
  },
  {
    key: 'studentType',
    label: 'Student Type',
    minWidth: '140px',
    getValue: (s) => (s.studentType || '').trim(),
  },
  {
    key: 'residentialType',
    label: 'Residential Type',
    minWidth: '150px',
    getValue: (s) => (s.residentialType || '').trim(),
  },
  {
    key: 'department',
    label: 'Department',
    minWidth: '140px',
    getValue: (s) => (s.department || '').trim(),
  },
  {
    key: 'session',
    label: 'Session',
    minWidth: '120px',
    getValue: (s) => (s.session || '').trim(),
  },
  {
    key: 'category',
    label: 'Category',
    minWidth: '130px',
    getValue: (s) => (s.category || '').trim(),
  },
  {
    key: 'group',
    label: 'Group',
    minWidth: '130px',
    getValue: (s) => (s.group || '').trim(),
  },
  {
    key: 'admissionDate',
    label: 'Admission Date',
    minWidth: '140px',
    getValue: (s) => (s.admissionDate || '').trim(),
  },
  {
    key: 'nationality',
    label: 'Nationality',
    minWidth: '130px',
    getValue: (s) => (s.nationality || '').trim(),
  },
  {
    key: 'birthRegNo',
    label: 'NID or Birth No',
    minWidth: '170px',
    getValue: (s) => (s.birthRegNo || '').trim(),
  },
  {
    key: 'studentHeight',
    label: 'Student Height',
    minWidth: '130px',
    getValue: (s) => (s.studentHeight || '').trim(),
  },
  {
    key: 'studentWeight',
    label: 'Student Weight',
    minWidth: '130px',
    getValue: (s) => (s.studentWeight || '').trim(),
  },
  {
    key: 'specialDisease',
    label: 'Special Disease',
    minWidth: '150px',
    getValue: (s) => (s.specialDisease || '').trim(),
  },
  {
    key: 'maritalStatus',
    label: 'Marital Status',
    minWidth: '130px',
    getValue: (s) => (s.maritalStatus || '').trim(),
  },
  {
    key: 'studentMobile',
    label: 'Student Mobile',
    minWidth: '140px',
    getValue: (s) => (s.studentMobile || '').trim(),
  },
  {
    key: 'email',
    label: 'Student Email',
    minWidth: '190px',
    getValue: (s) => (s.email || '').trim(),
  },
  {
    key: 'fatherNid',
    label: 'Father NID',
    minWidth: '160px',
    getValue: (s) => (s.fatherNid || '').trim(),
  },
  {
    key: 'fatherPhone',
    label: 'Father Mobile',
    minWidth: '140px',
    getValue: (s) => (s.fatherPhone || '').trim(),
  },
  {
    key: 'fatherEmail',
    label: 'Father Email',
    minWidth: '190px',
    getValue: (s) => (s.fatherEmail || '').trim(),
  },
  {
    key: 'fatherAddress',
    label: 'Father Address',
    minWidth: '200px',
    getValue: (s) => (s.fatherAddress || '').trim(),
  },
  {
    key: 'fatherProfession',
    label: 'Father Profession',
    minWidth: '150px',
    getValue: (s) => (s.fatherProfession || '').trim(),
  },
  {
    key: 'fatherIncome',
    label: 'Father Income',
    minWidth: '130px',
    getValue: (s) => (s.fatherIncome || '').trim(),
  },
  {
    key: 'fatherEducation',
    label: 'Father Education',
    minWidth: '150px',
    getValue: (s) => (s.fatherEducation || '').trim(),
  },
  {
    key: 'motherNid',
    label: 'Mother NID',
    minWidth: '160px',
    getValue: (s) => (s.motherNid || '').trim(),
  },
  {
    key: 'motherPhone',
    label: 'Mother Mobile',
    minWidth: '140px',
    getValue: (s) => (s.motherPhone || '').trim(),
  },
  {
    key: 'motherEmail',
    label: 'Mother Email',
    minWidth: '190px',
    getValue: (s) => (s.motherEmail || '').trim(),
  },
  {
    key: 'motherAddress',
    label: 'Mother Address',
    minWidth: '200px',
    getValue: (s) => (s.motherAddress || '').trim(),
  },
  {
    key: 'motherProfession',
    label: 'Mother Profession',
    minWidth: '150px',
    getValue: (s) => (s.motherProfession || '').trim(),
  },
  {
    key: 'motherIncome',
    label: 'Mother Income',
    minWidth: '130px',
    getValue: (s) => (s.motherIncome || '').trim(),
  },
  {
    key: 'motherEducation',
    label: 'Mother Education',
    minWidth: '150px',
    getValue: (s) => (s.motherEducation || '').trim(),
  },
  {
    key: 'presentDivision',
    label: 'Present Division',
    minWidth: '140px',
    getValue: (s) => (s.presentDivision || '').trim(),
  },
  {
    key: 'presentDistrict',
    label: 'Present District',
    minWidth: '140px',
    getValue: (s) => (s.presentDistrict || '').trim(),
  },
  {
    key: 'presentAddress',
    label: 'Present Address',
    minWidth: '220px',
    getValue: (s) => (s.presentAddress || '').trim(),
  },
  {
    key: 'permanentDivision',
    label: 'Permanent Division',
    minWidth: '140px',
    getValue: (s) => (s.permanentDivision || '').trim(),
  },
  {
    key: 'permanentDistrict',
    label: 'Permanent District',
    minWidth: '140px',
    getValue: (s) => (s.permanentDistrict || '').trim(),
  },
  {
    key: 'permanentAddress',
    label: 'Permanent Address',
    minWidth: '220px',
    getValue: (s) => (s.permanentAddress || '').trim(),
  },
  {
    key: 'previousSchool',
    label: 'Edu Information',
    minWidth: '160px',
    getValue: (s) => (s.previousSchool || '').trim(),
  },
  {
    key: 'quotaName',
    label: 'Quota Name',
    minWidth: '130px',
    getValue: () => '',
  },
  {
    key: 'vaccinated',
    label: 'Vaccinated',
    minWidth: '120px',
    getValue: () => '',
  },
  {
    key: 'vaccineName',
    label: 'Vaccine Name',
    minWidth: '140px',
    getValue: () => '',
  },
];

const DEFAULT_COLUMN_KEYS = ALL_COLUMNS.filter((c) => c.defaultSelected).map((c) => c.key);

const PDF_SHORT_LABELS_EN: Record<string, string> = {
  photoUrl: 'Photo',
  studentCode: 'ID',
  name: 'Student Name',
  nameBn: 'Name (BN)',
  roll: 'Roll',
  className: 'Class',
  shift: 'Shift',
  section: 'Section',
  gender: 'Gender',
  religion: 'Religion',
  bloodGroup: 'Blood',
  dateOfBirth: 'DOB',
  fatherName: "Father's Name",
  fatherNameBn: 'Father (BN)',
  motherName: "Mother's Name",
  motherNameBn: 'Mother (BN)',
  guardianPhone: 'Phone',
  guardianName: 'Guardian',
  guardianRelationship: 'Relation',
  studentType: 'Type',
  residentialType: 'Residential',
  department: 'Dept',
  session: 'Session',
  category: 'Category',
  group: 'Group',
  admissionDate: 'Admitted',
  nationality: 'Nationality',
  birthRegNo: 'Birth/NID',
  studentHeight: 'Height',
  studentWeight: 'Weight',
  specialDisease: 'Disease',
  maritalStatus: 'Marital',
  studentMobile: 'Student Mob.',
  email: 'Email',
  fatherNid: 'Father NID',
  fatherPhone: 'Father Mob.',
  fatherEmail: 'Father Email',
  fatherProfession: 'Father Job',
  fatherIncome: 'Father Inc.',
  fatherEducation: 'Father Edu.',
  motherNid: 'Mother NID',
  motherPhone: 'Mother Mob.',
  motherEmail: 'Mother Email',
  motherProfession: 'Mother Job',
  motherIncome: 'Mother Inc.',
  motherEducation: 'Mother Edu.',
  presentDivision: 'Pres. Div.',
  presentDistrict: 'Pres. Dist.',
  presentAddress: 'Present Address',
  permanentDivision: 'Perm. Div.',
  permanentDistrict: 'Perm. Dist.',
  permanentAddress: 'Permanent Address',
  previousSchool: 'Prev. School',
  quotaName: 'Quota',
  vaccinated: 'Vaccinated',
  vaccineName: 'Vaccine',
};

const PDF_SHORT_LABELS_BN: Record<string, string> = {
  photoUrl: 'ছবি',
  studentCode: 'আইডি',
  name: 'নাম',
  nameBn: 'নাম (বাংলা)',
  roll: 'রোল',
  className: 'শ্রেণি',
  shift: 'শিফট',
  section: 'শাখা',
  gender: 'লিঙ্গ',
  religion: 'ধর্ম',
  bloodGroup: 'রক্ত',
  dateOfBirth: 'জন্ম তারিখ',
  fatherName: 'পিতার নাম',
  fatherNameBn: 'পিতা (বাংলা)',
  motherName: 'মাতার নাম',
  motherNameBn: 'মাতা (বাংলা)',
  guardianPhone: 'ফোন',
  guardianName: 'অভিভাবক',
  guardianRelationship: 'সম্পর্ক',
  studentType: 'ধরন',
  residentialType: 'আবাসন',
  department: 'বিভাগ',
  session: 'সেশন',
  category: 'ক্যাটাগরি',
  group: 'গ্রুপ',
  admissionDate: 'ভর্তির তারিখ',
  nationality: 'জাতীয়তা',
  birthRegNo: 'জন্ম নি./এনআইডি',
  studentHeight: 'উচ্চতা',
  studentWeight: 'ওজন',
  specialDisease: 'রোগ',
  maritalStatus: 'বৈবাহিক',
  studentMobile: 'শিক্ষার্থীর ফোন',
  email: 'ইমেইল',
  fatherPhone: 'পিতার ফোন',
  motherPhone: 'মাতার ফোন',
  presentAddress: 'বর্তমান ঠিকানা',
  permanentAddress: 'স্থায়ী ঠিকানা',
};

const PDF_CENTER_COLS = new Set<string>([
  'photoUrl',
  'studentCode',
  'roll',
  'className',
  'shift',
  'section',
  'gender',
  'religion',
  'bloodGroup',
  'dateOfBirth',
  'guardianPhone',
  'fatherPhone',
  'motherPhone',
  'studentMobile',
  'group',
  'category',
  'session',
  'admissionDate',
  'studentType',
  'residentialType',
  'department',
  'nationality',
  'studentHeight',
  'studentWeight',
  'maritalStatus',
  'vaccinated',
]);

const BN_VALUE_COLS = new Set<string>([
  'gender',
  'religion',
  'className',
  'shift',
  'section',
  'department',
  'group',
  'studentType',
  'residentialType',
  'category',
  'nationality',
  'maritalStatus',
  'guardianRelationship',
  'vaccinated',
]);

function formatStudentCellForReport(
  col: ListColumnDef,
  student: StudentRecord,
  isBn: boolean,
  useBnDigits: boolean,
  selectedKeys: Set<string>
): string {
  const raw = col.getValue(student);
  if (col.isPhoto) return raw;

  // Keep emails & blood groups in standard ASCII format
  if (col.key === 'email' || col.key === 'fatherEmail' || col.key === 'motherEmail' || col.key === 'bloodGroup') {
    return raw;
  }

  // Dates localized with month names & digit toggle
  if (col.key === 'dateOfBirth' || col.key === 'admissionDate') {
    return raw ? formatDobLocalized(raw, isBn, useBnDigits) : '';
  }

  if (isBn) {
    // Student / Father / Mother names: prefer saved Bangla field, else auto-transliterate
    // If both EN and BN columns are explicitly selected together, keep the EN column in English
    if (col.key === 'name') {
      if (selectedKeys.has('nameBn')) return raw;
      return (student.nameBn || '').trim() || transliterateEnToBn(raw);
    }
    if (col.key === 'fatherName') {
      if (selectedKeys.has('fatherNameBn')) return raw;
      return (student.fatherNameBn || '').trim() || transliterateEnToBn(raw);
    }
    if (col.key === 'motherName') {
      if (selectedKeys.has('motherNameBn')) return raw;
      return (student.motherNameBn || '').trim() || transliterateEnToBn(raw);
    }
    if (col.key === 'nameBn') {
      return (student.nameBn || '').trim() || transliterateEnToBn(student.name || '');
    }
    if (col.key === 'fatherNameBn') {
      return (student.fatherNameBn || '').trim() || transliterateEnToBn(student.fatherName || '');
    }
    if (col.key === 'motherNameBn') {
      return (student.motherNameBn || '').trim() || transliterateEnToBn(student.motherName || '');
    }
    if (col.key === 'guardianName') {
      if (!raw) return '';
      const fName = (student.fatherName || '').trim().toLowerCase();
      const mName = (student.motherName || '').trim().toLowerCase();
      if (fName && raw.toLowerCase() === fName && (student.fatherNameBn || '').trim()) {
        return (student.fatherNameBn || '').trim();
      }
      if (mName && raw.toLowerCase() === mName && (student.motherNameBn || '').trim()) {
        return (student.motherNameBn || '').trim();
      }
      return /[\u0980-\u09FF]/.test(raw) ? raw : transliterateEnToBn(raw);
    }
    if (BN_VALUE_COLS.has(col.key)) {
      const translated = translateReportValueToBn(col.key as Parameters<typeof translateReportValueToBn>[0], raw);
      return localizeDigits(translated, useBnDigits);
    }
  }

  return localizeDigits(raw, useBnDigits);
}

function getClassSortRank(className: string): number {
  const n = className
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ')
    .trim();
  if (!n) return 9999;
  if (/\b(play|pre\s*primary)\b/.test(n) || /(প্লে|প্রাক)/.test(n)) return 1;
  if (/\b(nursery)\b/.test(n) || /(নার্সারি|নার্সারী)/.test(n)) return 2;
  if (/\b(kg|kindergarten)\b/.test(n) || /(কেজি)/.test(n)) return 3;
  if (/\b(one|1|i)\b/.test(n) || /(?:^|\s)(প্রথম|১|1st)(?:\s|$)/.test(n)) return 10;
  if (/\b(two|2|ii)\b/.test(n) || /(?:^|\s)(দ্বিতীয়|দ্বিতীয়|২|2nd)(?:\s|$)/.test(n)) return 20;
  if (/\b(three|3|iii)\b/.test(n) || /(?:^|\s)(তৃতীয়|তৃতীয়|৩|3rd)(?:\s|$)/.test(n)) return 30;
  if (/\b(four|4|iv)\b/.test(n) || /(?:^|\s)(চতুর্থ|৪|4th)(?:\s|$)/.test(n)) return 40;
  if (/\b(five|5|v)\b/.test(n) || /(?:^|\s)(পঞ্চম|৫|5th)(?:\s|$)/.test(n)) return 50;
  if (/\b(six|6|vi)\b/.test(n) || /(?:^|\s)(ষষ্ঠ|৬|6th)(?:\s|$)/.test(n)) return 60;
  if (/\b(seven|7|vii)\b/.test(n) || /(?:^|\s)(সপ্তম|৭|7th)(?:\s|$)/.test(n)) return 70;
  if (/\b(eight|8|viii)\b/.test(n) || /(?:^|\s)(অষ্টম|৮|8th)(?:\s|$)/.test(n)) return 80;
  if (/\b(nine|9|ix)\b/.test(n) || /(?:^|\s)(নবম|৯|9th)(?:\s|$)/.test(n)) return 90;
  if (/\b(ten|10|x)\b/.test(n) || /(?:^|\s)(দশম|১০|10th)(?:\s|$)/.test(n)) return 100;
  if (/\b(eleven|11|xi)\b/.test(n) || /(?:^|\s)(একাদশ|১১|11th)(?:\s|$)/.test(n)) return 110;
  if (/\b(twelve|12|xii)\b/.test(n) || /(?:^|\s)(দ্বাদশ|১২|12th)(?:\s|$)/.test(n)) return 120;
  return 9999;
}

function makeCssKey(className: string, shift: string, section: string): string {
  return `${className.trim()} - ${shift.trim()} - ${section.trim()}`;
}

interface TealSelectProps {
  label?: string;
  required?: boolean;
  value: string;
  placeholder: string;
  options: SelectOption[];
  disabled?: boolean;
  clearable?: boolean;
  openUpward?: boolean;
  onChange: (value: string) => void;
}

const TealSelect: React.FC<TealSelectProps> = ({
  label,
  required = false,
  value,
  placeholder,
  options,
  disabled = false,
  clearable = true,
  openUpward = false,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const selectedOption = options.find((opt) => opt.value === value);

  return (
    <div ref={rootRef} className="relative">
      {label && (
        <div className="text-[14px] leading-[22px] text-[#12343a] mb-[5px] truncate">
          {label}
          {required && <span className="text-[#ef4444] ml-0.5">*</span>}
        </div>
      )}
      <div
        role="combobox"
        aria-expanded={open}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((prev) => !prev);
          }
        }}
        className={`h-[45px] w-full rounded-[8px] border bg-white pl-[14px] pr-[8px] py-[8px] flex items-center justify-between transition-colors outline-none select-none ${
          disabled
            ? 'bg-slate-50 opacity-60 cursor-not-allowed border-[#b9ddd5]'
            : open
            ? 'border-[#5dcbbb] ring-2 ring-[#5dcbbb]/20 cursor-pointer'
            : 'border-[#b9ddd5] hover:border-[#5dcbbb] cursor-pointer'
        }`}
        style={{ boxShadow: '0px 1px 2px rgba(18, 18, 23, 0.05)' }}
      >
        <div
          className={`text-[14px] flex-1 truncate text-left ${
            selectedOption ? 'text-[#12343a]' : 'text-[#86aaa6]'
          }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </div>

        {clearable && selectedOption && !disabled && (
          <button
            type="button"
            aria-label={`Clear ${label || placeholder}`}
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
              setOpen(false);
            }}
            className="ml-2 mr-1 rounded-full p-0.5 hover:bg-slate-100 transition-colors cursor-pointer shrink-0 flex items-center justify-center"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="#000000" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M15 9L9 15M9 9L15 15" stroke="#000000" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}

        <motion.div
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="ml-1 shrink-0 flex items-center justify-center h-6 w-6"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path d="M6 9L12 15L18 9" stroke="#075a54" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </motion.div>
      </div>

      <AnimatePresence>
        {open && !disabled && (
          <motion.div
            initial={{ opacity: 0, y: openUpward ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: openUpward ? 4 : -4, scale: 0.98 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className={`absolute z-[120] left-0 right-0 bg-white border border-[#b9ddd5] rounded-[8px] shadow-[0_10px_25px_-5px_rgba(3,49,47,0.16)] overflow-hidden ${
              openUpward ? 'bottom-[calc(100%+4px)]' : 'top-[calc(100%+4px)]'
            }`}
          >
            <div className="max-h-[240px] overflow-y-auto py-1">
              {options.length === 0 ? (
                <div className="px-3.5 py-2.5 text-[13px] text-[#86aaa6] text-center">No options</div>
              ) : (
                options.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 text-[14px] transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#e5f8f4] text-[#075a54] font-semibold'
                          : 'text-[#12343a] hover:bg-[#eef8f5]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

interface TealMultiSelectProps {
  label: string;
  placeholder: string;
  options: SelectOption[];
  values: string[];
  onChange: (nextValues: string[]) => void;
}

const TealMultiSelect: React.FC<TealMultiSelectProps> = ({
  label,
  placeholder,
  options,
  values,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  const toggleValue = (val: string) => {
    if (values.includes(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <div className="text-[14px] leading-[22px] text-[#12343a] mb-[5px] truncate">{label}</div>
      <div
        role="combobox"
        aria-expanded={open}
        tabIndex={0}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((prev) => !prev);
          }
        }}
        className={`min-h-[45px] w-full rounded-[8px] border bg-white pl-[10px] pr-[8px] py-[6px] flex items-center justify-between gap-1.5 transition-colors outline-none select-none cursor-pointer ${
          open ? 'border-[#5dcbbb] ring-2 ring-[#5dcbbb]/20' : 'border-[#b9ddd5] hover:border-[#5dcbbb]'
        }`}
        style={{ boxShadow: '0px 1px 2px rgba(18, 18, 23, 0.05)' }}
      >
        <div className="flex-1 flex flex-wrap items-center gap-1.5 min-w-0">
          {values.length === 0 ? (
            <span className="text-[14px] text-[#86aaa6] px-1 truncate">{placeholder}</span>
          ) : (
            values.map((val) => (
              <span
                key={val}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#075a54] text-white text-[13px] font-medium ps-3 pe-1.5 py-1 max-w-full"
              >
                <span className="truncate">{val}</span>
                <button
                  type="button"
                  aria-label={`Remove ${val}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(values.filter((v) => v !== val));
                  }}
                  className="w-4 h-4 rounded-full bg-white text-[#075a54] flex items-center justify-center hover:bg-[#e5f8f4] cursor-pointer shrink-0"
                >
                  <X className="w-2.5 h-2.5" strokeWidth={2.75} />
                </button>
              </span>
            ))
          )}
        </div>

        <div className="flex items-center shrink-0">
          {values.length > 0 && (
            <button
              type="button"
              aria-label={`Clear ${label}`}
              onClick={(e) => {
                e.stopPropagation();
                onChange([]);
              }}
              className="mr-1 rounded-full p-0.5 hover:bg-slate-100 transition-colors cursor-pointer flex items-center justify-center"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="#000000" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M15 9L9 15M9 9L15 15" stroke="#000000" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          <motion.div
            animate={{ rotate: open ? 180 : 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="flex items-center justify-center h-6 w-6"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path d="M6 9L12 15L18 9" stroke="#075a54" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </motion.div>
        </div>
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className="absolute z-[120] left-0 right-0 top-[calc(100%+4px)] bg-white border border-[#b9ddd5] rounded-[8px] shadow-[0_10px_25px_-5px_rgba(3,49,47,0.18)] overflow-hidden"
          >
            <div className="p-2 bg-[#075a54]">
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  placeholder="Search"
                  className="w-full h-[36px] rounded-[6px] border border-white/25 bg-white/10 px-3 pr-8 text-[13px] text-white placeholder:text-white/70 outline-none focus:bg-white/15"
                />
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  className="absolute right-2.5 pointer-events-none"
                >
                  <circle cx="11" cy="11" r="7" stroke="white" strokeWidth="1.9" />
                  <path d="M20 20L16 16" stroke="white" strokeWidth="1.9" strokeLinecap="round" />
                </svg>
              </div>
            </div>
            <div className="max-h-[230px] overflow-y-auto py-1">
              {filteredOptions.length === 0 ? (
                <div className="px-3.5 py-2.5 text-[13px] text-[#86aaa6] text-center">No options</div>
              ) : (
                filteredOptions.map((opt) => {
                  const checked = values.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleValue(opt.value);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 text-[13.5px] flex items-center gap-2.5 transition-colors cursor-pointer ${
                        checked
                          ? 'bg-[#e5f8f4] text-[#075a54] font-semibold'
                          : 'text-[#12343a] hover:bg-[#eef8f5]'
                      }`}
                    >
                      <span
                        className={`w-[16px] h-[16px] rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-emerald-500 border-emerald-500 text-white'
                            : 'border-[#b9ddd5] bg-white'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                      </span>
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const StudentListReportPage: React.FC<StudentListReportPageProps> = ({
  institute,
  masterConfig,
  mappingsConfig,
  students,
  onSwitchTab,
}) => {
  const { tx, lang } = useLanguage();
  const yearOptions = useMemo<SelectOption[]>(() => {
    const years = new Set<string>();
    (masterConfig?.academicYears ?? []).forEach((y) => {
      if (y?.trim()) years.add(y.trim());
    });
    students.forEach((s) => {
      if (s.academicYear?.trim()) years.add(s.academicYear.trim());
    });
    const list = Array.from(years).sort((a, b) => b.localeCompare(a));
    if (list.length === 0) list.push(String(new Date().getFullYear()));
    return list.map((y) => ({ value: y, label: y }));
  }, [masterConfig?.academicYears, students]);

  const deptOptions = useMemo<SelectOption[]>(() => {
    const depts = new Set<string>();
    (masterConfig?.departments ?? []).forEach((d) => {
      if (d?.trim()) depts.add(d.trim());
    });
    (mappingsConfig?.rows ?? []).forEach((r) => {
      if (r.department?.trim()) depts.add(r.department.trim());
    });
    students.forEach((s) => {
      if (s.department?.trim()) depts.add(s.department.trim());
    });
    if (depts.size === 0) depts.add('School');
    return Array.from(depts).map((d) => ({ value: d, label: d }));
  }, [masterConfig?.departments, mappingsConfig?.rows, students]);

  const defaultYear = useMemo(
    () => masterConfig?.activeYear?.trim() || yearOptions[0]?.value || '',
    [masterConfig?.activeYear, yearOptions]
  );

  const savedFilter = useMemo(() => loadSharedReportFilter(institute.id), [institute.id]);
  const initialYear = useMemo(() => {
    if (savedFilter?.year && yearOptions.some((o) => o.value === savedFilter.year)) {
      return savedFilter.year;
    }
    return defaultYear;
  }, [defaultYear, savedFilter?.year, yearOptions]);

  const initialDepts = useMemo(() => {
    if (savedFilter?.dept && deptOptions.some((o) => o.value === savedFilter.dept)) {
      return [savedFilter.dept];
    }
    return [];
  }, [deptOptions, savedFilter?.dept]);

  const [selectedYear, setSelectedYear] = useState<string>(initialYear);
  const [selectedDepts, setSelectedDepts] = useState<string[]>(initialDepts);
  const [selectedCssList, setSelectedCssList] = useState<string[]>([]);
  const [drillClass, setDrillClass] = useState<string>('');
  const [drillShift, setDrillShift] = useState<string>('');
  const [drillSection, setDrillSection] = useState<string>('');
  const [drillGroup, setDrillGroup] = useState<string>('');
  const [drillCategory, setDrillCategory] = useState<string>('');

  const [appliedFilter, setAppliedFilter] = useState<{
    year: string;
    departments: string[];
    cssList: string[];
    className?: string;
    shift?: string;
    section?: string;
    group?: string;
    category?: string;
  }>({
    year: initialYear,
    departments: initialDepts,
    cssList: [],
  });

  const [selectedColKeys, setSelectedColKeys] = useState<string[]>(DEFAULT_COLUMN_KEYS);
  const [activePresetId, setActivePresetId] = useState<string>('');
  const [keyword, setKeyword] = useState<string>('');
  const [quickChip, setQuickChip] = useState<QuickListChip>('active');
  const [reportLang, setReportLang] = useState<'en' | 'bn'>(lang === 'bn' ? 'bn' : 'en');
  const [bnDigits, setBnDigits] = useState<boolean>(false);
  const [classPageBreak, setClassPageBreak] = useState<boolean>(false);
  const [hideEmptyColumns, setHideEmptyColumns] = useState<boolean>(true);
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const [rowsPerPage, setRowsPerPage] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [exportingType, setExportingType] = useState<'excel' | 'pdf-portrait' | 'pdf-landscape' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Consume drill-down handoff payload coming from Total / Gender / Religion summary rows
  useEffect(() => {
    const drill = consumeReportDrilldown(institute.id);
    if (!drill) return;
    const nextYear = drill.year || initialYear;
    const nextDepts = drill.dept ? [drill.dept] : [];
    const nextCss =
      drill.className && drill.shift && drill.section
        ? [makeCssKey(drill.className, drill.shift, drill.section)]
        : [];
    setSelectedYear(nextYear);
    setSelectedDepts(nextDepts);
    setSelectedCssList(nextCss);
    setDrillClass(nextCss.length > 0 ? '' : drill.className || '');
    setDrillShift(nextCss.length > 0 ? '' : drill.shift || '');
    setDrillSection(nextCss.length > 0 ? '' : drill.section || '');
    setDrillGroup(drill.group || '');
    setDrillCategory(drill.category || '');
    setQuickChip('active');
    setAppliedFilter({
      year: nextYear,
      departments: nextDepts,
      cssList: nextCss,
      className: nextCss.length > 0 ? undefined : drill.className,
      shift: nextCss.length > 0 ? undefined : drill.shift,
      section: nextCss.length > 0 ? undefined : drill.section,
      group: drill.group,
      category: drill.category,
    });
    setCurrentPage(1);
    setFeedback({
      type: 'success',
      text: tx(
        'Summary filter applied automatically.',
        'সারাংশ থেকে নির্বাচিত ফিল্টার স্বয়ংক্রিয়ভাবে প্রয়োগ হয়েছে।'
      ),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [institute.id]);

  useEffect(() => {
    if (!selectedYear && defaultYear) {
      setSelectedYear(defaultYear);
      setAppliedFilter((prev) => (prev.year ? prev : { ...prev, year: defaultYear }));
    }
  }, [defaultYear, selectedYear]);

  useEffect(() => {
    if (selectedYear || selectedDepts.length > 0) {
      saveSharedReportFilter(institute.id, {
        year: selectedYear,
        dept: selectedDepts[0] || '',
      });
    }
  }, [institute.id, selectedYear, selectedDepts]);

  const cssOptions = useMemo<SelectOption[]>(() => {
    const deptFilterSet = new Set(selectedDepts.map((d) => d.trim().toLowerCase()));
    const map = new Map<string, { className: string; shift: string; section: string; label: string }>();

    const addCombo = (deptRaw: string, classNameRaw: string, shiftRaw: string, sectionRaw: string) => {
      const dept = (deptRaw || 'School').trim();
      if (deptFilterSet.size > 0 && !deptFilterSet.has(dept.toLowerCase())) return;
      const cls = classNameRaw.trim();
      const shift = shiftRaw.trim();
      const section = sectionRaw.trim();
      if (!cls || !shift || !section) return;
      const label = makeCssKey(cls, shift, section);
      if (!map.has(label)) {
        map.set(label, { className: cls, shift, section, label });
      }
    };

    (mappingsConfig?.rows ?? []).forEach((r) => {
      if (!r.active) return;
      if (selectedYear && r.academicYear && r.academicYear.trim() !== selectedYear) return;
      (r.sections ?? []).forEach((sec) => {
        addCombo(r.department || 'School', r.className || '', r.shift || '', sec || '');
      });
    });

    students.forEach((s) => {
      if (selectedYear && (s.academicYear || '').trim() !== selectedYear) return;
      addCombo(s.department || 'School', s.className || '', s.shift || '', s.section || '');
    });

    return Array.from(map.values())
      .sort((a, b) => {
        const rankA = getClassSortRank(a.className);
        const rankB = getClassSortRank(b.className);
        if (rankA !== rankB) return rankA - rankB;
        const clsCmp = a.className.localeCompare(b.className);
        if (clsCmp !== 0) return clsCmp;
        const shCmp = a.shift.localeCompare(b.shift);
        if (shCmp !== 0) return shCmp;
        return a.section.localeCompare(b.section);
      })
      .map((item) => ({ value: item.label, label: item.label }));
  }, [mappingsConfig?.rows, selectedDepts, selectedYear, students]);

  useEffect(() => {
    if (selectedCssList.length === 0) return;
    const valid = new Set(cssOptions.map((o) => o.value));
    const pruned = selectedCssList.filter((v) => valid.has(v));
    if (pruned.length !== selectedCssList.length) {
      setSelectedCssList(pruned);
    }
  }, [cssOptions, selectedCssList]);

  const handleSearch = () => {
    setDrillClass('');
    setDrillShift('');
    setDrillSection('');
    setDrillGroup('');
    setDrillCategory('');
    setAppliedFilter({
      year: selectedYear.trim(),
      departments: [...selectedDepts],
      cssList: [...selectedCssList],
    });
    saveSharedReportFilter(institute.id, {
      year: selectedYear.trim(),
      dept: selectedDepts[0] || '',
    });
    setCurrentPage(1);
    setSelectedRowIds(new Set());
    setFeedback(null);
  };

  const clearDrillTags = () => {
    setDrillClass('');
    setDrillShift('');
    setDrillSection('');
    setDrillGroup('');
    setDrillCategory('');
    setAppliedFilter((prev) => ({
      year: prev.year,
      departments: prev.departments,
      cssList: prev.cssList,
    }));
    setCurrentPage(1);
  };

  const handleClearAll = () => {
    setSelectedYear(defaultYear);
    setSelectedDepts([]);
    setSelectedCssList([]);
    setDrillClass('');
    setDrillShift('');
    setDrillSection('');
    setDrillGroup('');
    setDrillCategory('');
    setAppliedFilter({ year: defaultYear, departments: [], cssList: [] });
    setKeyword('');
    setQuickChip('active');
    setSelectedRowIds(new Set());
    setCurrentPage(1);
    setFeedback(null);
  };

  const applyPreset = (presetId: string) => {
    const preset = STUDENT_LIST_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const validKeys = preset.columns.filter((k) => ALL_COLUMNS.some((c) => c.key === k));
    setSelectedColKeys(validKeys);
    setActivePresetId(presetId);
  };

  const hasDrillTags = Boolean(
    drillClass || drillShift || drillSection || drillGroup || drillCategory
  );

  const activeColumns = useMemo<ListColumnDef[]>(() => {
    const keySet = new Set(selectedColKeys);
    return ALL_COLUMNS.filter((c) => keySet.has(c.key));
  }, [selectedColKeys]);

  const toggleColumn = (key: string) => {
    setActivePresetId('');
    setSelectedColKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  // Scope matched by Year/Dept/CSS/Drilldown BEFORE quick status/missing-data chips & keyword
  const scopedStudents = useMemo<StudentRecord[]>(() => {
    const deptSet = new Set(appliedFilter.departments.map((d) => d.trim().toLowerCase()));
    const cssSet = new Set(appliedFilter.cssList);

    return students.filter((s) => {
      if (appliedFilter.year && (s.academicYear || '').trim() !== appliedFilter.year) return false;
      if (deptSet.size > 0) {
        const dept = (s.department || 'School').trim().toLowerCase();
        if (!deptSet.has(dept)) return false;
      }
      if (cssSet.size > 0) {
        const key = makeCssKey(s.className || '', s.shift || '', s.section || '');
        if (!cssSet.has(key)) return false;
      }
      if (
        appliedFilter.className &&
        (s.className || '').trim().toLowerCase() !== appliedFilter.className.trim().toLowerCase()
      ) {
        return false;
      }
      if (
        appliedFilter.shift &&
        (s.shift || '').trim().toLowerCase() !== appliedFilter.shift.trim().toLowerCase()
      ) {
        return false;
      }
      if (
        appliedFilter.section &&
        (s.section || '').trim().toLowerCase() !== appliedFilter.section.trim().toLowerCase()
      ) {
        return false;
      }
      if (
        appliedFilter.group &&
        ((s.group || 'Common').trim().toLowerCase() !== appliedFilter.group.trim().toLowerCase())
      ) {
        return false;
      }
      if (
        appliedFilter.category &&
        ((s.category || 'General').trim().toLowerCase() !==
          appliedFilter.category.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [appliedFilter, students]);

  const chipCounts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let noPhoto = 0;
    let noPhone = 0;
    for (const s of scopedStudents) {
      if (s.status === 'active') active += 1;
      else inactive += 1;
      if (!(s.photoUrl || '').trim()) noPhoto += 1;
      if (!(s.guardianPhone || s.fatherPhone || s.motherPhone || s.studentMobile || '').trim()) {
        noPhone += 1;
      }
    }
    return { all: scopedStudents.length, active, inactive, noPhoto, noPhone };
  }, [scopedStudents]);

  const filteredStudents = useMemo<StudentRecord[]>(() => {
    const q = keyword.trim().toLowerCase();

    return scopedStudents
      .filter((s) => {
        if (quickChip === 'active' && s.status !== 'active') return false;
        if (quickChip === 'inactive' && s.status === 'active') return false;
        if (quickChip === 'no-photo' && (s.photoUrl || '').trim()) return false;
        if (
          quickChip === 'no-phone' &&
          (s.guardianPhone || s.fatherPhone || s.motherPhone || s.studentMobile || '').trim()
        ) {
          return false;
        }
        if (q) {
          const haystack = [
            s.studentCode,
            s.name,
            s.nameBn,
            s.roll,
            s.fatherName,
            s.motherName,
            s.guardianPhone,
            s.className,
            s.shift,
            s.section,
            s.bloodGroup,
            s.religion,
            s.gender,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const rankA = getClassSortRank(a.className || '');
        const rankB = getClassSortRank(b.className || '');
        if (rankA !== rankB) return rankA - rankB;
        const clsCmp = (a.className || '').localeCompare(b.className || '');
        if (clsCmp !== 0) return clsCmp;
        const shCmp = (a.shift || '').localeCompare(b.shift || '');
        if (shCmp !== 0) return shCmp;
        const secCmp = (a.section || '').localeCompare(b.section || '');
        if (secCmp !== 0) return secCmp;
        const rollA = Number(a.roll);
        const rollB = Number(b.roll);
        if (Number.isFinite(rollA) && Number.isFinite(rollB) && rollA !== rollB) {
          return rollA - rollB;
        }
        return (a.studentCode || '').localeCompare(b.studentCode || '');
      });
  }, [keyword, quickChip, scopedStudents]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * rowsPerPage;
    return filteredStudents.slice(start, start + rowsPerPage);
  }, [filteredStudents, safePage, rowsPerPage]);

  const rangeStart = filteredStudents.length === 0 ? 0 : (safePage - 1) * rowsPerPage + 1;
  const rangeEnd = Math.min(safePage * rowsPerPage, filteredStudents.length);

  const pageNumbers = useMemo(() => {
    const pages: number[] = [];
    const maxButtons = 5;
    let start = Math.max(1, safePage - 2);
    const end = Math.min(totalPages, start + maxButtons - 1);
    start = Math.max(1, end - maxButtons + 1);
    for (let i = start; i <= end; i += 1) pages.push(i);
    return pages;
  }, [safePage, totalPages]);

  const allFilteredSelected =
    filteredStudents.length > 0 && filteredStudents.every((s) => selectedRowIds.has(s.id));

  const someFilteredSelected =
    !allFilteredSelected && filteredStudents.some((s) => selectedRowIds.has(s.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedRowIds((prev) => {
        const next = new Set(prev);
        filteredStudents.forEach((s) => next.delete(s.id));
        return next;
      });
    } else {
      setSelectedRowIds((prev) => {
        const next = new Set(prev);
        filteredStudents.forEach((s) => next.add(s.id));
        return next;
      });
    }
  };

  const toggleRow = (id: string) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedRowsForExport = useMemo(
    () => filteredStudents.filter((s) => selectedRowIds.has(s.id)),
    [filteredStudents, selectedRowIds]
  );

  // If specific rows are checked, export those; otherwise export all filtered rows seamlessly
  const rowsToExport = useMemo(
    () => (selectedRowsForExport.length > 0 ? selectedRowsForExport : filteredStudents),
    [filteredStudents, selectedRowsForExport]
  );

  const hiddenEmptyColCount = useMemo(() => {
    if (rowsToExport.length === 0) return 0;
    return activeColumns.filter((col) => rowsToExport.every((s) => !col.getValue(s))).length;
  }, [activeColumns, rowsToExport]);

  const pdfExportCols = useMemo(() => {
    if (!hideEmptyColumns || rowsToExport.length === 0) return activeColumns;
    return activeColumns.filter((col) => rowsToExport.some((s) => Boolean(col.getValue(s))));
  }, [activeColumns, hideEmptyColumns, rowsToExport]);

  const excelExportCols = useMemo(() => {
    const nonPhoto = activeColumns.filter((c) => !c.isPhoto);
    if (!hideEmptyColumns || rowsToExport.length === 0) return nonPhoto;
    return nonPhoto.filter((col) => rowsToExport.some((s) => Boolean(col.getValue(s))));
  }, [activeColumns, hideEmptyColumns, rowsToExport]);

  const exportDisabled =
    rowsToExport.length === 0 || activeColumns.length === 0 || exportingType !== null;

  const handleExportExcel = async () => {
    if (exportDisabled) return;
    if (excelExportCols.length === 0) {
      setFeedback({
        type: 'error',
        text: tx(
          'All selected columns are empty. Turn off "Hide Empty Columns" to export.',
          'নির্বাচিত সব কলাম খালি। রপ্তানি করতে "খালি কলাম লুকান" বন্ধ করুন।'
        ),
      });
      return;
    }
    setExportingType('excel');
    setFeedback(null);

    try {
      const XLSX = await import('xlsx');
      const isBn = reportLang === 'bn';
      const useBnDigits = bnDigits;
      const exportCols = excelExportCols;
      const selectedKeySet = new Set(exportCols.map((c) => c.key));
      const getExcelHeader = (col: ListColumnDef): string => {
        if (!isBn) return col.label;
        if (col.key === 'name' && selectedKeySet.has('nameBn')) return 'নাম (ইংরেজি)';
        if (col.key === 'fatherName' && selectedKeySet.has('fatherNameBn')) return 'পিতা (ইংরেজি)';
        if (col.key === 'motherName' && selectedKeySet.has('motherNameBn')) return 'মাতা (ইংরেজি)';
        return PDF_SHORT_LABELS_BN[col.key] || col.label;
      };
      const headers = [isBn ? 'ক্র.' : 'SL', ...exportCols.map(getExcelHeader)];
      const dataRows = rowsToExport.map((s, idx) => [
        useBnDigits ? localizeDigits(idx + 1, true) : idx + 1,
        ...exportCols.map(
          (c) => formatStudentCellForReport(c, s, isBn, useBnDigits, selectedKeySet) || '—'
        ),
      ]);

      const deptLabel =
        appliedFilter.departments.length > 0
          ? appliedFilter.departments
              .map((d) => (isBn ? translateReportValueToBn('department', d) : d))
              .join(', ')
          : isBn
          ? 'সব'
          : 'All';

      const sheetData = [
        [isBn && institute.nameBn ? institute.nameBn : institute.name],
        [isBn ? 'শিক্ষার্থী তালিকা প্রতিবেদন' : 'Student List Report'],
        [
          `${isBn ? 'শিক্ষাবর্ষ' : 'Academic Year'}: ${
            appliedFilter.year ? localizeDigits(appliedFilter.year, useBnDigits) : isBn ? 'সব' : 'All'
          }`,
          `${isBn ? 'বিভাগ' : 'Departments'}: ${deptLabel}`,
          `${isBn ? 'মোট শিক্ষার্থী' : 'Total Exported'}: ${localizeDigits(rowsToExport.length, useBnDigits)}`,
          `${isBn ? 'তারিখ' : 'Date'}: ${formatOfficialReportDate(new Date(), isBn, useBnDigits)}`,
        ],
        [],
        headers,
        ...dataRows,
      ];

      const ws = XLSX.utils.aoa_to_sheet(sheetData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Student List');
      XLSX.writeFile(wb, `student_list_${appliedFilter.year || 'all'}.xlsx`);
      setFeedback({
        type: 'success',
        text: tx('Excel downloaded successfully.', 'এক্সেল ফাইল সফলভাবে ডাউনলোড হয়েছে।'),
      });
    } catch {
      setFeedback({
        type: 'error',
        text: tx('Failed to generate Excel file.', 'এক্সেল ফাইল তৈরি করা যায়নি।'),
      });
    } finally {
      setExportingType(null);
    }
  };

  const handleExportPdf = async (orientation: 'portrait' | 'landscape') => {
    if (exportDisabled) return;
    const exportCols = pdfExportCols;
    if (exportCols.length === 0) {
      setFeedback({
        type: 'error',
        text: tx(
          'All selected columns are empty. Turn off "Hide Empty Columns" to export.',
          'নির্বাচিত সব কলাম খালি। পিডিএফ করতে "খালি কলাম লুকান" বন্ধ করুন।'
        ),
      });
      return;
    }

    setExportingType(orientation === 'portrait' ? 'pdf-portrait' : 'pdf-landscape');
    setFeedback(null);

    const isBn = reportLang === 'bn';
    const useBnDigits = bnDigits;
    const selectedKeySet = new Set(exportCols.map((c) => c.key));
    const hasPhotoCol = exportCols.some((c) => c.isPhoto);
    const rowsPerPdfPage = hasPhotoCol
      ? orientation === 'landscape'
        ? 12
        : 18
      : orientation === 'landscape'
      ? 16
      : 24;

    // Build page chunks; when classPageBreak is enabled, start each class on a fresh page
    interface PdfChunk {
      classTitle: string;
      rows: StudentRecord[];
      startSerial: number;
      showSignatures: boolean;
      sectionLabel: string;
    }
    const chunks: PdfChunk[] = [];
    if (classPageBreak) {
      const grouped = new Map<string, StudentRecord[]>();
      rowsToExport.forEach((s) => {
        const key = (s.className || 'Unassigned').trim() || 'Unassigned';
        const list = grouped.get(key) || [];
        list.push(s);
        grouped.set(key, list);
      });
      Array.from(grouped.entries()).forEach(([cls, list]) => {
        const clsLabel = isBn ? translateReportValueToBn('className', cls) : cls;
        for (let i = 0; i < list.length; i += rowsPerPdfPage) {
          const isLastOfClass = i + rowsPerPdfPage >= list.length;
          chunks.push({
            classTitle: cls,
            rows: list.slice(i, i + rowsPerPdfPage),
            startSerial: i,
            showSignatures: isLastOfClass,
            sectionLabel: `${isBn ? 'শ্রেণি' : 'Class'}: ${localizeDigits(clsLabel, useBnDigits)} (${localizeDigits(list.length, useBnDigits)})`,
          });
        }
      });
    } else {
      for (let i = 0; i < rowsToExport.length; i += rowsPerPdfPage) {
        const isLast = i + rowsPerPdfPage >= rowsToExport.length;
        chunks.push({
          classTitle: '',
          rows: rowsToExport.slice(i, i + rowsPerPdfPage),
          startSerial: i,
          showSignatures: isLast,
          sectionLabel: '',
        });
      }
    }

    const canvasWidth = orientation === 'landscape' ? 1122 : 794;
    const canvasHeight = orientation === 'landscape' ? 794 : 1123;
    const host = document.createElement('div');
    host.style.position = 'fixed';
    host.style.left = '-10000px';
    host.style.top = '0';
    host.style.width = `${canvasWidth}px`;
    host.style.background = '#ffffff';
    host.style.zIndex = '-1';
    host.style.fontFamily = "'Hind Siliguri', 'Noto Sans Bengali', 'Inter', Arial, sans-serif";
    document.body.appendChild(host);

    const now = new Date();
    const dateStr = formatOfficialReportDate(now, isBn, useBnDigits);
    const printedAt = formatOfficialReportDate(now, isBn, useBnDigits, true);

    const contactParts: string[] = [];
    if (institute.code) {
      contactParts.push(
        `${isBn ? 'ইআইআইএন/কোড' : 'EIIN/Code'}: ${localizeDigits(institute.code, useBnDigits)}`
      );
    }
    if (institute.phone) {
      contactParts.push(
        `${isBn ? 'ফোন' : 'Phone'}: ${localizeDigits(institute.phone, useBnDigits)}`
      );
    }
    if (institute.email) {
      contactParts.push(`${isBn ? 'ইমেইল' : 'Email'}: ${institute.email}`);
    }
    const contactLine = contactParts.join('  •  ');

    // Derive compact Class/Shift/Section filter summary for subtitle
    const formatCssPart = (cls?: string, shf?: string, sec?: string) => {
      const mapped = [
        cls ? (isBn ? translateReportValueToBn('className', cls) : cls) : '',
        shf ? (isBn ? translateReportValueToBn('shift', shf) : shf) : '',
        sec ? (isBn ? translateReportValueToBn('section', sec) : sec) : '',
      ].filter(Boolean);
      return localizeDigits(mapped.join('-'), useBnDigits);
    };
    const filterCssLabel = (() => {
      if (appliedFilter.cssList.length > 0) {
        const formatted = appliedFilter.cssList.slice(0, 3).map((k) => {
          const [cls, shf, sec] = k.includes('|||') ? k.split('|||') : k.split(' - ');
          return formatCssPart(cls, shf, sec);
        });
        const extra =
          appliedFilter.cssList.length > 3
            ? ` +${localizeDigits(appliedFilter.cssList.length - 3, useBnDigits)}`
            : '';
        return formatted.join(', ') + extra;
      }
      return formatCssPart(
        appliedFilter.className,
        appliedFilter.shift,
        appliedFilter.section
      );
    })();

    // Gender counts for compact summary strip
    const boyCount = rowsToExport.filter((s) => /^male|boy|ছেলে|পুরুষ$/i.test((s.gender || '').trim())).length;
    const girlCount = rowsToExport.filter((s) =>
      /^female|girl|মেয়ে|মহিলা|নারী$/i.test((s.gender || '').trim())
    ).length;

    const getPdfHeaderLabel = (col: ListColumnDef): string => {
      if (isBn) {
        if (col.key === 'name' && selectedKeySet.has('nameBn')) return 'নাম (ইংরেজি)';
        if (col.key === 'fatherName' && selectedKeySet.has('fatherNameBn')) return 'পিতা (ইংরেজি)';
        if (col.key === 'motherName' && selectedKeySet.has('motherNameBn')) return 'মাতা (ইংরেজি)';
        if (PDF_SHORT_LABELS_BN[col.key]) return PDF_SHORT_LABELS_BN[col.key];
      }
      if (!isBn && PDF_SHORT_LABELS_EN[col.key]) return PDF_SHORT_LABELS_EN[col.key];
      return col.label;
    };

    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas-pro'),
        import('jspdf'),
      ]);

      const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();

      const colCount = exportCols.length;
      const fontSize =
        colCount > 14 ? '8px' : colCount > 10 ? '8.75px' : colCount > 7 ? '9.5px' : '10.25px';
      const headerFontSize =
        colCount > 14 ? '7.75px' : colCount > 10 ? '8.5px' : colCount > 7 ? '9.25px' : '9.75px';
      const cellPad = colCount > 12 ? '4px 4px' : colCount > 8 ? '5px 5.5px' : '6px 7px';
      const photoSize = orientation === 'landscape' ? '26px' : colCount > 9 ? '24px' : '28px';

      for (let pIdx = 0; pIdx < chunks.length; pIdx += 1) {
        const chunk = chunks[pIdx];
        host.textContent = '';

        const wrapper = document.createElement('div');
        wrapper.style.width = `${canvasWidth}px`;
        wrapper.style.minHeight = `${canvasHeight}px`;
        wrapper.style.padding = '24px 26px 18px';
        wrapper.style.boxSizing = 'border-box';
        wrapper.style.background = '#ffffff';
        wrapper.style.color = '#03312f';
        wrapper.style.display = 'flex';
        wrapper.style.flexDirection = 'column';
        wrapper.style.justifyContent = 'space-between';

        // Top section: Official Header + Table + Summary strip
        const topSection = document.createElement('div');

        const headerRow = document.createElement('div');
        headerRow.style.display = 'flex';
        headerRow.style.alignItems = 'center';
        headerRow.style.justifyContent = 'center';
        headerRow.style.gap = '14px';
        headerRow.style.borderBottom = '2px solid #075a54';
        headerRow.style.paddingBottom = '10px';
        headerRow.style.marginBottom = '12px';

        if (institute.logoDataUrl) {
          const logo = document.createElement('img');
          logo.src = institute.logoDataUrl;
          logo.crossOrigin = 'anonymous';
          logo.style.width = '54px';
          logo.style.height = '54px';
          logo.style.objectFit = 'contain';
          logo.style.borderRadius = '8px';
          logo.style.flexShrink = '0';
          headerRow.appendChild(logo);
        }

        const headerText = document.createElement('div');
        headerText.style.textAlign = 'center';

        const title = document.createElement('div');
        title.textContent = isBn && institute.nameBn ? institute.nameBn : institute.name;
        title.style.fontSize = '19px';
        title.style.fontWeight = '700';
        title.style.lineHeight = '1.2';
        title.style.color = '#03312f';
        headerText.appendChild(title);

        if (institute.address) {
          const addr = document.createElement('div');
          addr.textContent = institute.address;
          addr.style.fontSize = '10.5px';
          addr.style.color = '#0b7369';
          addr.style.marginTop = '2px';
          headerText.appendChild(addr);
        }

        if (contactLine) {
          const contact = document.createElement('div');
          contact.textContent = contactLine;
          contact.style.fontSize = '9.5px';
          contact.style.color = '#475569';
          contact.style.marginTop = '1px';
          headerText.appendChild(contact);
        }

        const heading = document.createElement('div');
        heading.textContent = isBn ? 'শিক্ষার্থী তালিকা প্রতিবেদন' : 'Student List Report';
        heading.style.fontSize = '13.5px';
        heading.style.fontWeight = '700';
        heading.style.color = '#0f8f7f';
        heading.style.marginTop = '4px';
        headerText.appendChild(heading);

        const subParts = [
          `${isBn ? 'শিক্ষাবর্ষ' : 'Year'}: ${
            appliedFilter.year ? localizeDigits(appliedFilter.year, useBnDigits) : isBn ? 'সব' : 'All'
          }`,
          `${isBn ? 'বিভাগ' : 'Dept'}: ${
            appliedFilter.departments.length > 0
              ? appliedFilter.departments
                  .map((d) => (isBn ? translateReportValueToBn('department', d) : d))
                  .join(', ')
              : isBn
              ? 'সব'
              : 'All'
          }`,
        ];
        if (filterCssLabel) {
          subParts.push(`${isBn ? 'শ্রেণি-শিফট-শাখা' : 'Class-Shift-Sec'}: ${filterCssLabel}`);
        }
        subParts.push(`${isBn ? 'মোট' : 'Total'}: ${localizeDigits(rowsToExport.length, useBnDigits)}`);
        subParts.push(`${isBn ? 'তারিখ' : 'Date'}: ${dateStr}`);
        if (chunk.sectionLabel) subParts.push(chunk.sectionLabel);

        const sub = document.createElement('div');
        sub.textContent = subParts.join('  •  ');
        sub.style.fontSize = '9.75px';
        sub.style.color = '#12343a';
        sub.style.marginTop = '2px';
        headerText.appendChild(sub);

        headerRow.appendChild(headerText);
        topSection.appendChild(headerRow);

        const table = document.createElement('table');
        table.style.width = '100%';
        table.style.borderCollapse = 'collapse';
        table.style.fontSize = fontSize;
        table.style.tableLayout = 'auto';

        const thead = document.createElement('thead');
        const htr = document.createElement('tr');
        htr.style.background = '#075a54';
        htr.style.color = '#f0fbf8';

        const slTh = document.createElement('th');
        slTh.textContent = isBn ? 'ক্র.' : 'SL';
        slTh.style.border = '1px solid #075a54';
        slTh.style.padding = '6px 7px';
        slTh.style.minWidth = '28px';
        slTh.style.textAlign = 'center';
        slTh.style.fontSize = headerFontSize;
        slTh.style.fontWeight = '700';
        slTh.style.whiteSpace = 'nowrap';
        slTh.style.wordBreak = 'keep-all';
        htr.appendChild(slTh);

        exportCols.forEach((col) => {
          const th = document.createElement('th');
          th.textContent = getPdfHeaderLabel(col);
          th.style.border = '1px solid #075a54';
          th.style.padding = cellPad;
          th.style.fontSize = headerFontSize;
          th.style.textAlign = PDF_CENTER_COLS.has(col.key) ? 'center' : 'left';
          th.style.fontWeight = '700';
          th.style.whiteSpace = 'nowrap';
          th.style.wordBreak = 'keep-all';
          htr.appendChild(th);
        });
        thead.appendChild(htr);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        chunk.rows.forEach((student, rIdx) => {
          const tr = document.createElement('tr');
          tr.style.background = rIdx % 2 === 1 ? '#eef8f5' : '#ffffff';

          const slTd = document.createElement('td');
          slTd.textContent = localizeDigits(chunk.startSerial + rIdx + 1, useBnDigits);
          slTd.style.border = '1px solid #c5ebe2';
          slTd.style.padding = '5px 7px';
          slTd.style.minWidth = '28px';
          slTd.style.textAlign = 'center';
          slTd.style.verticalAlign = 'middle';
          slTd.style.color = '#12343a';
          slTd.style.whiteSpace = 'nowrap';
          tr.appendChild(slTd);

          exportCols.forEach((col) => {
            const td = document.createElement('td');
            const isCenter = PDF_CENTER_COLS.has(col.key);
            td.style.border = '1px solid #c5ebe2';
            td.style.padding = col.isPhoto ? '3px 5px' : cellPad;
            td.style.textAlign = isCenter ? 'center' : 'left';
            td.style.verticalAlign = 'middle';
            td.style.color = '#12343a';

            if (col.isPhoto) {
              const url = col.getValue(student);
              if (url) {
                const img = document.createElement('img');
                img.src = url;
                img.crossOrigin = 'anonymous';
                img.style.width = photoSize;
                img.style.height = photoSize;
                img.style.objectFit = 'cover';
                img.style.borderRadius = '5px';
                img.style.border = '1px solid #b9ddd5';
                img.style.display = 'inline-block';
                img.style.verticalAlign = 'middle';
                td.appendChild(img);
              } else {
                td.textContent = '—';
                td.style.color = '#64748b';
              }
            } else {
              const val = formatStudentCellForReport(
                col,
                student,
                isBn,
                useBnDigits,
                selectedKeySet
              );
              td.textContent = val || '—';
              if (!val) td.style.color = '#64748b';
              if (
                col.key === 'studentCode' ||
                col.key === 'roll' ||
                col.key === 'bloodGroup' ||
                col.key === 'dateOfBirth' ||
                col.key === 'guardianPhone' ||
                col.key === 'fatherPhone' ||
                col.key === 'motherPhone' ||
                col.key === 'studentMobile'
              ) {
                td.style.whiteSpace = 'nowrap';
              } else {
                td.style.wordBreak = 'break-word';
              }
            }
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        topSection.appendChild(table);

        // Compact summary strip right under the table on the final page of the list
        if (pIdx === chunks.length - 1 || chunk.showSignatures) {
          const strip = document.createElement('div');
          strip.style.display = 'flex';
          strip.style.justifyContent = 'flex-end';
          strip.style.gap = '14px';
          strip.style.marginTop = '8px';
          strip.style.padding = '5px 10px';
          strip.style.background = '#f0fbf8';
          strip.style.border = '1px solid #c5ebe2';
          strip.style.borderRadius = '4px';
          strip.style.fontSize = '9.5px';
          strip.style.fontWeight = '600';
          strip.style.color = '#075a54';

          const summaryItems = [
            `${isBn ? 'মোট শিক্ষার্থী' : 'Total'}: ${localizeDigits(rowsToExport.length, useBnDigits)}`,
          ];
          if (boyCount > 0 || girlCount > 0) {
            summaryItems.push(`${isBn ? 'ছেলে' : 'Boys'}: ${localizeDigits(boyCount, useBnDigits)}`);
            summaryItems.push(`${isBn ? 'মেয়ে' : 'Girls'}: ${localizeDigits(girlCount, useBnDigits)}`);
          }
          if (hideEmptyColumns && hiddenEmptyColCount > 0) {
            summaryItems.push(
              isBn
                ? `${localizeDigits(hiddenEmptyColCount, useBnDigits)}টি খালি কলাম লুকানো`
                : `${localizeDigits(hiddenEmptyColCount, useBnDigits)} empty col(s) hidden`
            );
          }
          strip.textContent = summaryItems.join('   •   ');
          topSection.appendChild(strip);
        }

        wrapper.appendChild(topSection);

        // Bottom section anchored at the bottom of A4
        const bottomSection = document.createElement('div');
        bottomSection.style.marginTop = '24px';

        if (chunk.showSignatures) {
          const sigRow = document.createElement('div');
          sigRow.style.display = 'flex';
          sigRow.style.justifyContent = 'space-between';
          sigRow.style.alignItems = 'flex-end';
          sigRow.style.marginBottom = '16px';
          sigRow.style.padding = '0 22px';
          sigRow.style.fontSize = '10.5px';
          sigRow.style.color = '#334155';

          const leftSig = document.createElement('div');
          leftSig.textContent = isBn ? 'প্রস্তুতকারী / শ্রেণি শিক্ষক' : 'Prepared By / Class Teacher';
          leftSig.style.borderTop = '1px solid #475569';
          leftSig.style.paddingTop = '5px';
          leftSig.style.minWidth = '165px';
          leftSig.style.textAlign = 'center';

          const rightSig = document.createElement('div');
          rightSig.textContent = isBn ? 'প্রধান শিক্ষক / অধ্যক্ষ' : 'Headmaster / Principal';
          rightSig.style.borderTop = '1px solid #475569';
          rightSig.style.paddingTop = '5px';
          rightSig.style.minWidth = '165px';
          rightSig.style.textAlign = 'center';

          sigRow.appendChild(leftSig);
          sigRow.appendChild(rightSig);
          bottomSection.appendChild(sigRow);
        }

        const footer = document.createElement('div');
        footer.style.display = 'flex';
        footer.style.justifyContent = 'space-between';
        footer.style.alignItems = 'center';
        footer.style.borderTop = '1px solid #cbd5e1';
        footer.style.paddingTop = '6px';
        footer.style.fontSize = '9.25px';
        footer.style.color = '#475569';

        const footLeft = document.createElement('span');
        footLeft.textContent = `${isBn ? 'প্রিন্ট সময়' : 'Printed'}: ${printedAt}`;
        const footRight = document.createElement('span');
        footRight.textContent = `${isBn ? 'পৃষ্ঠা' : 'Page'} ${localizeDigits(pIdx + 1, useBnDigits)} / ${localizeDigits(chunks.length, useBnDigits)}`;
        footRight.style.color = '#0b7369';
        footRight.style.fontWeight = '600';

        footer.appendChild(footLeft);
        footer.appendChild(footRight);
        bottomSection.appendChild(footer);

        wrapper.appendChild(bottomSection);
        host.appendChild(wrapper);

        const canvas = await html2canvas(wrapper, {
          scale: 3,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
        });

        if (pIdx > 0) pdf.addPage();
        if (hasPhotoCol) {
          const imgData = canvas.toDataURL('image/jpeg', 0.94);
          pdf.addImage(imgData, 'JPEG', 0, 0, pageW, pageH, undefined, 'FAST');
        } else {
          const imgData = canvas.toDataURL('image/png');
          pdf.addImage(imgData, 'PNG', 0, 0, pageW, pageH, undefined, 'MEDIUM');
        }
      }

      pdf.save(`student_list_${appliedFilter.year || 'all'}_${orientation}.pdf`);
      setFeedback({
        type: 'success',
        text: tx(
          `Official PDF (${orientation}) downloaded.`,
          `অফিশিয়াল পিডিএফ (${orientation === 'landscape' ? 'ল্যান্ডস্কেপ' : 'পোর্ট্রেট'}) ডাউনলোড হয়েছে।`
        ),
      });
    } catch {
      setFeedback({
        type: 'error',
        text: tx('Failed to generate PDF. Please try again.', 'পিডিএফ তৈরি করা যায়নি। আবার চেষ্টা করুন।'),
      });
    } finally {
      document.body.removeChild(host);
      setExportingType(null);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <StudentReportTabsBar
        activeMode="stu-rep-list"
        students={students}
        yearFilter={selectedYear}
        onSwitchTab={onSwitchTab}
      />

      {feedback && (
        <div
          className={`mb-4 p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current/70 hover:text-current cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ================= CARD 1: FILTER CARD ================= */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px]">
        <div className="relative mt-[19.5px]">
          <div className="border border-[#b9ddd5] rounded-[8px] bg-white pt-[24px] px-[16px] pb-[10px]">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-x-[14px]">
              <div className="mb-[14px]">
                <TealSelect
                  label="Academic Year"
                  value={selectedYear}
                  placeholder="Select academic year"
                  options={yearOptions}
                  onChange={setSelectedYear}
                />
              </div>

              <div className="mb-[14px]">
                <TealMultiSelect
                  label="Department(s)"
                  placeholder="Select department(s)"
                  options={deptOptions}
                  values={selectedDepts}
                  onChange={setSelectedDepts}
                />
              </div>

              <div className="mb-[14px]">
                <TealMultiSelect
                  label="Class-shift-section(s)"
                  placeholder="Select class-shift-section(s)"
                  options={cssOptions}
                  values={selectedCssList}
                  onChange={setSelectedCssList}
                />
              </div>

              <div className="mb-[14px] flex flex-col justify-end md:mt-[27px]">
                <button
                  type="button"
                  onClick={handleSearch}
                  className="w-full md:min-w-[140px] min-h-[43px] rounded-[8px] px-[14px] py-[7px] flex items-center justify-center gap-2 text-white text-[14px] font-semibold transition-opacity hover:opacity-95 cursor-pointer"
                  style={{
                    background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <circle cx="11" cy="11" r="7" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M20 20L16 16" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>Search</span>
                </button>
              </div>
            </div>
          </div>

          {/* Floating Gradient Badge */}
          <div
            className="absolute top-[-19.5px] left-[17px] max-w-[90%] h-[39px] rounded-[6px] px-[24.5px] flex items-center justify-center overflow-hidden pointer-events-none"
            style={{ background: 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)' }}
          >
            <span className="text-white text-[14px] font-semibold truncate">
              Active Students: List Report
            </span>
          </div>
        </div>
      </div>

      {/* ================= CARD 2: COLUMNS + TOOLBAR + TABLE ================= */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px] mt-[28px]">
        {/* Section 2A: Floating Columns Selector */}
        <div className="mb-[14px]">
          <div className="relative mt-[19.5px]">
            <div className="border border-[#b9ddd5] rounded-[8px] bg-white pt-[26px] px-[14px] sm:px-[16px] pb-[14px]">
              {hasDrillTags && (
                <div className="mb-3 px-3 py-2 rounded-lg bg-[#eef8f5] border border-[#0f8f7f]/40 flex flex-wrap items-center justify-between gap-2 text-xs text-[#075a54]">
                  <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                    <Sparkles className="w-3.5 h-3.5 text-[#0f8f7f]" />
                    <span>{tx('Drill-down:', 'ড্রিল-ডাউন:')}</span>
                    {drillClass && (
                      <span className="px-2 py-0.5 rounded bg-white border border-[#b9ddd5]">
                        {tx('Class', 'শ্রেণি')}: {drillClass}
                      </span>
                    )}
                    {drillShift && (
                      <span className="px-2 py-0.5 rounded bg-white border border-[#b9ddd5]">
                        {tx('Shift', 'শিফট')}: {drillShift}
                      </span>
                    )}
                    {drillSection && (
                      <span className="px-2 py-0.5 rounded bg-white border border-[#b9ddd5]">
                        {tx('Section', 'শাখা')}: {drillSection}
                      </span>
                    )}
                    {drillGroup && (
                      <span className="px-2 py-0.5 rounded bg-white border border-[#b9ddd5]">
                        {tx('Group', 'গ্রুপ')}: {drillGroup}
                      </span>
                    )}
                    {drillCategory && (
                      <span className="px-2 py-0.5 rounded bg-white border border-[#b9ddd5]">
                        {tx('Category', 'ক্যাটাগরি')}: {drillCategory}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={clearDrillTags}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-semibold cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    {tx('Clear filter', 'ফিল্টার সরান')}
                  </button>
                </div>
              )}

              {/* 1-Click Report Presets Bar */}
              <div className="mb-3 pb-3 border-b border-[#b9ddd5]/70 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-[#075a54] mr-1">
                  <Layers className="w-3.5 h-3.5" />
                  {tx('Quick Presets:', 'দ্রুত প্রিসেট:')}
                </span>
                {STUDENT_LIST_PRESETS.map((preset) => {
                  const active = activePresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset.id)}
                      className={`px-3 py-1.5 rounded-lg text-[11.5px] font-semibold border transition-all cursor-pointer ${
                        active
                          ? 'bg-[#075a54] text-white border-[#075a54] shadow-2xs'
                          : 'bg-[#f4fbf9] text-[#12343a] border-[#b9ddd5] hover:bg-[#e5f8f4] hover:border-[#0f8f7f]/50'
                      }`}
                    >
                      {tx(preset.en, preset.bn)}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3.5">
                <div className="flex items-start gap-2.5 sm:gap-3 flex-1 min-w-0">
                  <div className="w-1.5 h-8 sm:h-9 rounded-full bg-[#0f8f7f] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-black text-[#03312f] text-sm sm:text-base leading-tight">
                      {tx('Select Columns to Display', 'দেখানোর জন্য কলাম নির্বাচন করুন')}
                    </div>
                    <div className="text-[#044642] text-[10px] sm:text-[11px] mt-0.5 leading-tight">
                      {tx(
                        'Pick a preset above or customize individual fields below',
                        'উপরের প্রিসেট বেছে নিন অথবা নিচে নিজের মতো কলাম সাজান'
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedColKeys(ALL_COLUMNS.map((c) => c.key))}
                    className="bg-[#e5f8f4] border border-[#bdece3] text-[#075a54] font-bold text-[10px] sm:text-[11px] px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg hover:bg-[#d5f3ed] transition-colors cursor-pointer"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedColKeys([])}
                    className="bg-[#e1f5f0] border border-[#c5ebe2] text-[#044642] font-bold text-[10px] sm:text-[11px] px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg hover:bg-[#d1eee7] transition-colors cursor-pointer"
                  >
                    Clear All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedColKeys(DEFAULT_COLUMN_KEYS)}
                    className="bg-amber-50 border border-amber-100 text-amber-700 font-bold text-[10px] sm:text-[11px] px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg hover:bg-amber-100 transition-colors cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-y-[12px] gap-x-2">
                {ALL_COLUMNS.map((col) => {
                  const checked = selectedColKeys.includes(col.key);
                  return (
                    <button
                      key={col.key}
                      type="button"
                      onClick={() => toggleColumn(col.key)}
                      className="flex items-center text-left select-none cursor-pointer group min-w-0"
                    >
                      <span
                        className={`w-[17px] h-[17px] rounded-[5px] border-[1.5px] flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'border-emerald-500 bg-emerald-500 text-white'
                            : 'border-[#b9ddd5] bg-transparent group-hover:border-[#0f8f7f]'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                      </span>
                      <span className="ml-2.5 text-[11.5px] sm:text-[13px] font-medium text-[#12343a] leading-[15px] truncate">
                        {col.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="text-[10px] sm:text-[11px] text-[#044642] mt-2.5">
                {selectedColKeys.length} of {ALL_COLUMNS.length} selected
              </div>
            </div>

            {/* Floating Columns Badge */}
            <div
              className="absolute top-[-19.5px] left-[17px] max-w-[90%] h-[39px] rounded-[6px] px-[24.5px] flex items-center justify-center overflow-hidden pointer-events-none"
              style={{ background: 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)' }}
            >
              <span className="text-white text-[14px] font-semibold truncate">Columns</span>
            </div>
          </div>
        </div>

        {/* Section 2B: Quick Status & Missing-Data Chips + PDF Options */}
        <div className="mb-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 bg-[#f4fbf9] border border-[#b9ddd5]/80 rounded-xl p-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', en: 'All', bn: 'সব', count: chipCounts.all, cls: 'slate' },
                { id: 'active', en: 'Active', bn: 'সক্রিয়', count: chipCounts.active, cls: 'emerald' },
                { id: 'inactive', en: 'Inactive', bn: 'নিষ্ক্রিয়', count: chipCounts.inactive, cls: 'rose' },
                { id: 'no-photo', en: 'No Photo', bn: 'ছবি নেই', count: chipCounts.noPhoto, cls: 'amber' },
                { id: 'no-phone', en: 'No Phone', bn: 'ফোন নেই', count: chipCounts.noPhone, cls: 'orange' },
              ] as const
            ).map((chip) => {
              const active = quickChip === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    setQuickChip(chip.id);
                    setCurrentPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold border transition-colors cursor-pointer tabular-nums ${
                    active
                      ? 'bg-[#075a54] text-white border-[#075a54]'
                      : 'bg-white text-[#12343a] border-[#b9ddd5] hover:bg-[#e5f8f4]'
                  }`}
                >
                  {tx(chip.en, chip.bn)} ({chip.count})
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11.5px]">
            <div className="inline-flex items-center gap-1.5">
              <span className="font-semibold text-[#075a54]">
                {tx('PDF Header:', 'পিডিএফ ভাষা:')}
              </span>
              <div className="inline-flex rounded-md border border-[#b9ddd5] bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setReportLang('en')}
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer ${
                    reportLang === 'en' ? 'bg-[#075a54] text-white' : 'text-[#12343a]'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setReportLang('bn')}
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer ${
                    reportLang === 'bn' ? 'bg-[#075a54] text-white' : 'text-[#12343a]'
                  }`}
                >
                  BN
                </button>
              </div>
            </div>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none font-semibold text-[#12343a]">
              <input
                type="checkbox"
                checked={bnDigits}
                onChange={(e) => setBnDigits(e.target.checked)}
                className="accent-[#075a54] w-3.5 h-3.5"
              />
              <span>{tx('Bengali Digits', 'বাংলা সংখ্যা')}</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none font-semibold text-[#12343a]">
              <input
                type="checkbox"
                checked={classPageBreak}
                onChange={(e) => setClassPageBreak(e.target.checked)}
                className="accent-[#075a54] w-3.5 h-3.5"
              />
              <span>{tx('Class-wise Page Break', 'শ্রেণি অনুযায়ী নতুন পৃষ্ঠা')}</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none font-semibold text-[#12343a]">
              <input
                type="checkbox"
                checked={hideEmptyColumns}
                onChange={(e) => setHideEmptyColumns(e.target.checked)}
                className="accent-[#075a54] w-3.5 h-3.5"
              />
              <span>
                {tx('Hide Empty Columns', 'খালি কলাম লুকান')}
                {hiddenEmptyColCount > 0 && (
                  <span className="ml-1 text-[10.5px] font-bold text-[#0f8f7f]">
                    ({hiddenEmptyColCount})
                  </span>
                )}
              </span>
            </label>
          </div>
        </div>

        {/* Section 2B-ii: Toolbar Row */}
        <div className="mb-4 flex flex-col lg:flex-row gap-y-3 lg:gap-x-4 lg:items-center justify-between">
          <div className="text-[14px] font-bold text-[#12343a] shrink-0">
            {tx('Total records', 'মোট রেকর্ড')}: {filteredStudents.length}
            {selectedRowsForExport.length > 0 ? (
              <span className="ml-2 text-[12px] font-semibold text-[#0f8f7f]">
                ({selectedRowsForExport.length} {tx('selected', 'নির্বাচিত')})
              </span>
            ) : (
              <span className="ml-2 text-[11px] font-medium text-[#4c726d]">
                ({tx('Exports all filtered', 'সব ফিল্টারকৃত রপ্তানি হবে')})
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-start lg:justify-end lg:flex-1 gap-[8px]">
            <button
              type="button"
              disabled={exportDisabled}
              onClick={() => void handleExportExcel()}
              className="flex-1 basis-[46%] lg:flex-none lg:min-w-[100px] lg:px-3.5 min-h-[43px] rounded-[8px] px-[6px] py-[7px] flex items-center justify-center gap-1.5 text-white text-[12.5px] font-semibold transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                <path d="M14 2H6C4.89543 2 4 2.89543 4 4V20C4 21.1046 4.89543 22 6 22H18C19.1046 22 20 21.1046 20 20V8L14 2Z" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M14 2V8H20" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M8 13H16M8 17H16M12 10V20" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>
                {exportingType === 'excel'
                  ? tx('Exporting...', 'তৈরি হচ্ছে...')
                  : `${tx('Excel', 'এক্সেল')} (${rowsToExport.length})`}
              </span>
            </button>

            <button
              type="button"
              disabled={exportDisabled}
              onClick={() => void handleExportPdf('portrait')}
              className="flex-1 basis-[46%] lg:flex-none lg:min-w-[130px] lg:px-3.5 min-h-[43px] rounded-[8px] px-[6px] py-[7px] flex items-center justify-center gap-1.5 text-white text-[12.5px] font-semibold transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                <path d="M12 3.5V15M12 15L7 10M12 15L17 10M4 14.5V17C4 18.6569 5.34315 20 7 20H17C18.6569 20 20 18.6569 20 17V14.5" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>
                {exportingType === 'pdf-portrait'
                  ? tx('Generating...', 'তৈরি হচ্ছে...')
                  : tx('PDF (Portrait)', 'পিডিএফ (পোর্ট্রেট)')}
              </span>
            </button>

            <button
              type="button"
              disabled={exportDisabled}
              onClick={() => void handleExportPdf('landscape')}
              className="flex-1 basis-[46%] lg:flex-none lg:min-w-[140px] lg:px-3.5 min-h-[43px] rounded-[8px] px-[6px] py-[7px] flex items-center justify-center gap-1.5 text-white text-[12.5px] font-semibold transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                <path d="M12 3.5V15M12 15L7 10M12 15L17 10M4 14.5V17C4 18.6569 5.34315 20 7 20H17C18.6569 20 20 18.6569 20 17V14.5" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>
                {exportingType === 'pdf-landscape'
                  ? tx('Generating...', 'তৈরি হচ্ছে...')
                  : tx('PDF (Landscape)', 'পিডিএফ (ল্যান্ডস্কেপ)')}
              </span>
            </button>

            <button
              type="button"
              onClick={handleClearAll}
              className="flex-1 basis-[46%] lg:flex-none lg:min-w-[90px] lg:px-3.5 min-h-[43px] rounded-[8px] px-[6px] py-[7px] flex items-center justify-center gap-1.5 text-white text-[12.5px] font-semibold transition-opacity hover:opacity-95 cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                <path d="M18 6L6 18M6 6L18 18" stroke="white" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>{tx('Clear', 'মুছুন')}</span>
            </button>

            <input
              type="text"
              value={keyword}
              onChange={(e) => {
                setKeyword(e.target.value);
                setCurrentPage(1);
              }}
              placeholder={tx('Search name, roll, ID, phone...', 'নাম, রোল, আইডি, ফোন খুঁজুন...')}
              className="w-full lg:w-[240px] h-[43px] rounded-[8px] border border-[#b9ddd5] bg-white px-[10.5px] text-sm text-[#12343a] placeholder:text-[#64748b] outline-none focus:border-[#5dcbbb] focus:ring-2 focus:ring-[#5dcbbb]/20 transition-colors"
              style={{ boxShadow: '0px 1px 2px rgba(18, 18, 23, 0.05)' }}
            />
          </div>
        </div>

        {/* Section 2C: Data Table Card */}
        <div
          className="overflow-hidden bg-white rounded-2xl border border-[#98d9cc]/90"
          style={{ boxShadow: '0px 2px 8px rgba(0, 0, 0, 0.04)' }}
        >
          <div className="overflow-x-auto">
            <table className="w-full border-collapse min-w-max">
              <thead>
                <tr
                  style={{
                    background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)',
                  }}
                >
                  <th className="w-[50px] min-w-[50px] px-3 py-[12px] border-r border-white/10 text-center">
                    <button
                      type="button"
                      aria-label={allFilteredSelected ? 'Deselect all rows' : 'Select all rows'}
                      onClick={toggleSelectAllFiltered}
                      className={`w-[18px] h-[18px] rounded-[5px] border-[1.5px] mx-auto flex items-center justify-center transition-colors cursor-pointer ${
                        allFilteredSelected || someFilteredSelected
                          ? 'border-emerald-400 bg-emerald-500 text-white'
                          : 'border-[#b9ddd5] bg-transparent hover:border-white'
                      }`}
                    >
                      {allFilteredSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                      {someFilteredSelected && !allFilteredSelected && (
                        <span className="w-2.5 h-[2px] bg-white rounded-full" />
                      )}
                    </button>
                  </th>
                  <th className="w-[76px] min-w-[76px] px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center whitespace-nowrap">
                    SL
                  </th>
                  {activeColumns.map((col) => (
                    <th
                      key={col.key}
                      style={{ minWidth: col.minWidth }}
                      className="px-[16px] py-[12px] border-r border-white/10 last:border-r-0 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left whitespace-nowrap"
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activeColumns.length === 0 ? (
                  <tr className="bg-white border-b border-[#f1f5f9]">
                    <td
                      colSpan={2}
                      className="px-[16px] py-[28px] text-[13px] text-[#86aaa6] text-center"
                    >
                      Please select at least one column to display.
                    </td>
                  </tr>
                ) : paginatedRows.length === 0 ? (
                  <tr className="bg-white border-b border-[#f1f5f9]">
                    <td
                      colSpan={2 + activeColumns.length}
                      className="px-[16px] py-[28px] text-[13px] text-[#86aaa6] text-center"
                    >
                      No active students found matching the selected filters.
                    </td>
                  </tr>
                ) : (
                  paginatedRows.map((student, idx) => {
                    const checked = selectedRowIds.has(student.id);
                    const serial = (safePage - 1) * rowsPerPage + idx + 1;
                    return (
                      <tr
                        key={student.id}
                        className={`border-b border-[#f1f5f9] hover:bg-[#e5f8f4]/40 transition-colors ${
                          checked
                            ? 'bg-[#d9f3ec]'
                            : idx % 2 === 1
                            ? 'bg-[#e1f5f0]/60'
                            : 'bg-white'
                        }`}
                      >
                        <td className="px-3 py-[12px] border-r border-[#f1f5f9] text-center">
                          <button
                            type="button"
                            aria-label={`Select ${student.name}`}
                            onClick={() => toggleRow(student.id)}
                            className={`w-[18px] h-[18px] rounded-[5px] border-[1.5px] mx-auto flex items-center justify-center transition-colors cursor-pointer ${
                              checked
                                ? 'border-emerald-500 bg-emerald-500 text-white'
                                : 'border-[#b9ddd5] bg-white hover:border-[#0f8f7f]'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                          </button>
                        </td>
                        <td className="px-[16px] py-[12px] border-r border-[#f1f5f9] text-sm text-black text-center tabular-nums">
                          {serial}
                        </td>
                        {activeColumns.map((col) => {
                          const raw = col.getValue(student);
                          if (col.isPhoto) {
                            return (
                              <td
                                key={col.key}
                                className="px-[16px] py-[8px] border-r border-[#f1f5f9] last:border-r-0 text-sm text-black"
                              >
                                {raw ? (
                                  <img
                                    src={raw}
                                    alt={student.name}
                                    className="w-9 h-9 rounded-full object-cover border border-[#b9ddd5]"
                                  />
                                ) : (
                                  <span className="text-[#86aaa6]">—</span>
                                )}
                              </td>
                            );
                          }
                          return (
                            <td
                              key={col.key}
                              className={`px-[16px] py-[12px] border-r border-[#f1f5f9] last:border-r-0 text-sm text-black whitespace-nowrap ${
                                col.isName ? 'font-medium' : ''
                              }`}
                            >
                              {raw || '—'}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="bg-[#eef8f5] border-t border-[#98d9cc] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#0f8f7f]">Rows</span>
                <div className="w-[120px]">
                  <TealSelect
                    value={String(rowsPerPage)}
                    placeholder="25"
                    options={ROWS_OPTIONS}
                    clearable={false}
                    openUpward
                    onChange={(val) => {
                      const next = Number(val) || 25;
                      setRowsPerPage(next);
                      setCurrentPage(1);
                    }}
                  />
                </div>
              </div>
              <div className="text-xs font-semibold text-[#0f8f7f] tabular-nums">
                {rangeStart}-{rangeEnd} of {filteredStudents.length}
              </div>
            </div>

            <div className="flex items-center justify-center gap-[6px]">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage(1)}
                aria-label="First page"
                className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer hover:bg-[#e5f8f4] transition-colors"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                  <path d="M18 17L13 12L18 7M11 17L6 12L11 7" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer hover:bg-[#e5f8f4] transition-colors"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                  <path d="M15 18L9 12L15 6" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>

              {pageNumbers.map((num) => {
                const active = num === safePage;
                return (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setCurrentPage(num)}
                    className={`h-9 min-w-[36px] px-1.5 rounded-xl border text-sm flex items-center justify-center transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0f8f7f] border-[#0f8f7f] text-[#f0fbf8] font-bold shadow-[0_3px_6px_rgba(15,143,127,0.3)]'
                        : 'bg-white border-[#98d9cc] text-[#075a54] font-medium hover:bg-[#e5f8f4]'
                    }`}
                  >
                    {num}
                  </button>
                );
              })}

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer hover:bg-[#e5f8f4] transition-colors"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                  <path d="M9 18L15 12L9 6" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage(totalPages)}
                aria-label="Last page"
                className="h-9 w-9 rounded-xl border border-[#98d9cc] bg-white text-[#0f8f7f] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer hover:bg-[#e5f8f4] transition-colors"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                  <path d="M6 17L11 12L6 7M13 17L18 12L13 7" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
