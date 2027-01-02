import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, ImagePlus, Trash2, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  hasDigitsInName,
  isValidPhone11,
  sanitizeDigitsOnly,
  sanitizeNameOnly,
  sanitizePhoneInput,
  transliterateEnToBn,
} from '../lib/inputValidation';
import { bulkUpdateStudents, isValidSixDigitStudentCode } from '../services/studentService';
import { loadSharedUpdateFilter, saveSharedUpdateFilter } from '../lib/studentUpdateShared';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  Institute,
  InstituteStats,
  StudentRecord,
} from '../types/portal';

interface StudentOtherInfoPageProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig?: ClassMappingsPayload;
  students: StudentRecord[];
  onStudentsUpdated: (allStudents: StudentRecord[], nextStats: InstituteStats) => void;
}

interface SelectOption {
  value: string;
  label: string;
}

interface PlacementCombo {
  key: string;
  label: string;
  className: string;
  shift: string;
  section: string;
}

type OtherColumnKey =
  | 'studentCode'
  | 'maritalStatus'
  | 'name'
  | 'nameBn'
  | 'roll'
  | 'gender'
  | 'religion'
  | 'bloodGroup'
  | 'dateOfBirth'
  | 'birthRegNo'
  | 'studentMobile'
  | 'fatherPhotoUrl'
  | 'motherPhotoUrl'
  | 'guardianPhotoUrl'
  | 'fatherName'
  | 'fatherNameBn'
  | 'fatherAddress'
  | 'fatherPhone'
  | 'fatherEmail'
  | 'fatherNid'
  | 'fatherProfession'
  | 'fatherEducation'
  | 'fatherIncome'
  | 'motherNameBn'
  | 'motherName'
  | 'motherAddress'
  | 'motherPhone'
  | 'motherEmail'
  | 'motherNid'
  | 'motherProfession'
  | 'motherEducation'
  | 'motherIncome'
  | 'guardianName'
  | 'guardianRelationship'
  | 'guardianPhone'
  | 'studentType'
  | 'residentialType'
  | 'presentDivision'
  | 'presentDistrict'
  | 'presentUpazila'
  | 'presentPostOffice'
  | 'presentPoliceStation'
  | 'presentAddress'
  | 'permanentDivision'
  | 'permanentDistrict'
  | 'permanentUpazila'
  | 'permanentPostOffice'
  | 'permanentPoliceStation'
  | 'permanentAddress'
  | 'email'
  | 'nationality'
  | 'studentHeight'
  | 'studentWeight'
  | 'specialDisease'
  | 'admissionDate'
  | 'guardianOccupation'
  | 'guardianEmail'
  | 'guardianNid'
  | 'guardianEducation'
  | 'guardianYearlyIncome'
  | 'guardianProperty'
  | 'presentPostCode'
  | 'permanentPostCode';

type ColumnKind =
  | 'studentCode'
  | 'name'
  | 'nameBn'
  | 'digits'
  | 'phone'
  | 'nid'
  | 'date'
  | 'email'
  | 'photo'
  | 'select'
  | 'text';

interface ColumnDef {
  key: OtherColumnKey;
  label: string;
  defaultVisible: boolean;
  minWidthClass: string;
  flexGrow?: boolean;
  kind: ColumnKind;
  options?: string[];
  maxLength?: number;
}

const GENDER_OPTIONS = ['Male', 'Female'];
const RELIGION_OPTIONS = ['Islam', 'Hinduism', 'Christianity', 'Buddhism'];
const BLOOD_GROUP_OPTIONS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const MARITAL_STATUS_OPTIONS = ['Unmarried', 'Married'];
const STUDENT_TYPE_OPTIONS = ['Regular', 'Irregular', 'New', 'Old', 'Transfer'];
const RESIDENTIAL_TYPE_OPTIONS = ['Non-Residential', 'Residential', 'Day Care'];

const COLUMNS: ColumnDef[] = [
  { key: 'studentCode', label: 'Student ID', defaultVisible: true, minWidthClass: 'min-w-[150px]', flexGrow: true, kind: 'studentCode', maxLength: 6 },
  { key: 'maritalStatus', label: 'Marital Status', defaultVisible: false, minWidthClass: 'min-w-[140px]', flexGrow: true, kind: 'select', options: MARITAL_STATUS_OPTIONS },
  { key: 'name', label: 'Student Name', defaultVisible: true, minWidthClass: 'min-w-[200px]', flexGrow: true, kind: 'name' },
  { key: 'nameBn', label: 'Student Name (Bangla)', defaultVisible: false, minWidthClass: 'min-w-[190px]', flexGrow: true, kind: 'nameBn' },
  { key: 'roll', label: 'Class Roll', defaultVisible: true, minWidthClass: 'min-w-[100px]', flexGrow: true, kind: 'digits' },
  { key: 'gender', label: 'Gender', defaultVisible: true, minWidthClass: 'min-w-[130px]', flexGrow: true, kind: 'select', options: GENDER_OPTIONS },
  { key: 'religion', label: 'Religion', defaultVisible: true, minWidthClass: 'min-w-[150px]', flexGrow: true, kind: 'select', options: RELIGION_OPTIONS },
  { key: 'bloodGroup', label: 'Blood Group', defaultVisible: false, minWidthClass: 'min-w-[125px]', flexGrow: true, kind: 'select', options: BLOOD_GROUP_OPTIONS },
  { key: 'dateOfBirth', label: 'Date of Birth', defaultVisible: false, minWidthClass: 'min-w-[150px]', flexGrow: true, kind: 'date' },
  { key: 'birthRegNo', label: 'Birth Registration No.', defaultVisible: false, minWidthClass: 'min-w-[190px]', flexGrow: true, kind: 'nid', maxLength: 17 },
  { key: 'studentMobile', label: 'Student Mobile', defaultVisible: false, minWidthClass: 'min-w-[155px]', flexGrow: true, kind: 'phone', maxLength: 11 },
  { key: 'fatherPhotoUrl', label: 'Father Photo', defaultVisible: false, minWidthClass: 'min-w-[135px]', flexGrow: false, kind: 'photo' },
  { key: 'motherPhotoUrl', label: 'Mother Photo', defaultVisible: false, minWidthClass: 'min-w-[135px]', flexGrow: false, kind: 'photo' },
  { key: 'guardianPhotoUrl', label: 'Guardian Photo', defaultVisible: false, minWidthClass: 'min-w-[140px]', flexGrow: false, kind: 'photo' },
  { key: 'fatherName', label: 'Father Name', defaultVisible: true, minWidthClass: 'min-w-[180px]', flexGrow: true, kind: 'name' },
  { key: 'fatherNameBn', label: 'Father Name (Bangla)', defaultVisible: false, minWidthClass: 'min-w-[190px]', flexGrow: true, kind: 'nameBn' },
  { key: 'fatherAddress', label: 'Father Address', defaultVisible: false, minWidthClass: 'min-w-[180px]', flexGrow: true, kind: 'text' },
  { key: 'fatherPhone', label: 'Father Mobile', defaultVisible: false, minWidthClass: 'min-w-[155px]', flexGrow: true, kind: 'phone', maxLength: 11 },
  { key: 'fatherEmail', label: 'Father Email', defaultVisible: false, minWidthClass: 'min-w-[180px]', flexGrow: true, kind: 'email' },
  { key: 'fatherNid', label: 'Father NID', defaultVisible: false, minWidthClass: 'min-w-[180px]', flexGrow: true, kind: 'nid', maxLength: 17 },
  { key: 'fatherProfession', label: 'Father Profession', defaultVisible: false, minWidthClass: 'min-w-[160px]', flexGrow: true, kind: 'text' },
  { key: 'fatherEducation', label: 'Father Education', defaultVisible: false, minWidthClass: 'min-w-[160px]', flexGrow: true, kind: 'text' },
  { key: 'fatherIncome', label: 'Father Income', defaultVisible: false, minWidthClass: 'min-w-[145px]', flexGrow: true, kind: 'digits' },
  { key: 'motherNameBn', label: 'Mother Name (Bangla)', defaultVisible: false, minWidthClass: 'min-w-[190px]', flexGrow: true, kind: 'nameBn' },
  { key: 'motherName', label: 'Mother Name', defaultVisible: true, minWidthClass: 'min-w-[180px]', flexGrow: true, kind: 'name' },
  { key: 'motherAddress', label: 'Mother Address', defaultVisible: false, minWidthClass: 'min-w-[180px]', flexGrow: true, kind: 'text' },
  { key: 'motherPhone', label: 'Mother Mobile', defaultVisible: false, minWidthClass: 'min-w-[155px]', flexGrow: true, kind: 'phone', maxLength: 11 },
  { key: 'motherEmail', label: 'Mother Email', defaultVisible: false, minWidthClass: 'min-w-[180px]', flexGrow: true, kind: 'email' },
  { key: 'motherNid', label: 'Mother NID', defaultVisible: false, minWidthClass: 'min-w-[180px]', flexGrow: true, kind: 'nid', maxLength: 17 },
  { key: 'motherProfession', label: 'Mother Profession', defaultVisible: false, minWidthClass: 'min-w-[160px]', flexGrow: true, kind: 'text' },
  { key: 'motherEducation', label: 'Mother Education', defaultVisible: false, minWidthClass: 'min-w-[160px]', flexGrow: true, kind: 'text' },
  { key: 'motherIncome', label: 'Mother Income', defaultVisible: false, minWidthClass: 'min-w-[145px]', flexGrow: true, kind: 'digits' },
  { key: 'guardianName', label: 'Guardian Name', defaultVisible: false, minWidthClass: 'min-w-[180px]', flexGrow: true, kind: 'name' },
  { key: 'guardianRelationship', label: 'Guardian Relationship', defaultVisible: false, minWidthClass: 'min-w-[165px]', flexGrow: true, kind: 'text' },
  { key: 'guardianPhone', label: 'Guardian Mobile', defaultVisible: true, minWidthClass: 'min-w-[150px]', flexGrow: true, kind: 'phone', maxLength: 11 },
  { key: 'studentType', label: 'Student Type', defaultVisible: false, minWidthClass: 'min-w-[140px]', flexGrow: true, kind: 'select', options: STUDENT_TYPE_OPTIONS },
  { key: 'residentialType', label: 'Residential Type', defaultVisible: false, minWidthClass: 'min-w-[155px]', flexGrow: true, kind: 'select', options: RESIDENTIAL_TYPE_OPTIONS },
  { key: 'presentDivision', label: 'Present Division', defaultVisible: false, minWidthClass: 'min-w-[150px]', flexGrow: true, kind: 'text' },
  { key: 'presentDistrict', label: 'Present District', defaultVisible: false, minWidthClass: 'min-w-[150px]', flexGrow: true, kind: 'text' },
  { key: 'presentUpazila', label: 'Present Upazila', defaultVisible: false, minWidthClass: 'min-w-[150px]', flexGrow: true, kind: 'text' },
  { key: 'presentPostOffice', label: 'Present Post Office', defaultVisible: false, minWidthClass: 'min-w-[160px]', flexGrow: true, kind: 'text' },
  { key: 'presentPoliceStation', label: 'Present Police Station', defaultVisible: false, minWidthClass: 'min-w-[165px]', flexGrow: true, kind: 'text' },
  { key: 'presentAddress', label: 'Present Address', defaultVisible: false, minWidthClass: 'min-w-[200px]', flexGrow: true, kind: 'text' },
  { key: 'permanentDivision', label: 'Permanent Division', defaultVisible: false, minWidthClass: 'min-w-[155px]', flexGrow: true, kind: 'text' },
  { key: 'permanentDistrict', label: 'Permanent District', defaultVisible: false, minWidthClass: 'min-w-[155px]', flexGrow: true, kind: 'text' },
  { key: 'permanentUpazila', label: 'Permanent Upazila', defaultVisible: false, minWidthClass: 'min-w-[155px]', flexGrow: true, kind: 'text' },
  { key: 'permanentPostOffice', label: 'Permanent Post Office', defaultVisible: false, minWidthClass: 'min-w-[165px]', flexGrow: true, kind: 'text' },
  { key: 'permanentPoliceStation', label: 'Permanent Police Station', defaultVisible: false, minWidthClass: 'min-w-[175px]', flexGrow: true, kind: 'text' },
  { key: 'permanentAddress', label: 'Permanent Address', defaultVisible: false, minWidthClass: 'min-w-[200px]', flexGrow: true, kind: 'text' },
  { key: 'email', label: 'Student Email', defaultVisible: false, minWidthClass: 'min-w-[180px]', flexGrow: true, kind: 'email' },
  { key: 'nationality', label: 'Nationality', defaultVisible: false, minWidthClass: 'min-w-[140px]', flexGrow: true, kind: 'text' },
  { key: 'studentHeight', label: 'Student Height', defaultVisible: false, minWidthClass: 'min-w-[140px]', flexGrow: true, kind: 'text' },
  { key: 'studentWeight', label: 'Student Weight', defaultVisible: false, minWidthClass: 'min-w-[140px]', flexGrow: true, kind: 'text' },
  { key: 'specialDisease', label: 'Special Disease', defaultVisible: false, minWidthClass: 'min-w-[155px]', flexGrow: true, kind: 'text' },
  { key: 'admissionDate', label: 'Admission Date', defaultVisible: false, minWidthClass: 'min-w-[150px]', flexGrow: true, kind: 'date' },
  { key: 'guardianOccupation', label: 'Guardian Occupation', defaultVisible: false, minWidthClass: 'min-w-[165px]', flexGrow: true, kind: 'text' },
  { key: 'guardianEmail', label: 'Guardian Email', defaultVisible: false, minWidthClass: 'min-w-[180px]', flexGrow: true, kind: 'email' },
  { key: 'guardianNid', label: 'Guardian NID', defaultVisible: false, minWidthClass: 'min-w-[180px]', flexGrow: true, kind: 'nid', maxLength: 17 },
  { key: 'guardianEducation', label: 'Guardian Education', defaultVisible: false, minWidthClass: 'min-w-[165px]', flexGrow: true, kind: 'text' },
  { key: 'guardianYearlyIncome', label: 'Guardian Yearly Income', defaultVisible: false, minWidthClass: 'min-w-[175px]', flexGrow: true, kind: 'digits' },
  { key: 'guardianProperty', label: 'Guardian Property', defaultVisible: false, minWidthClass: 'min-w-[165px]', flexGrow: true, kind: 'text' },
  { key: 'presentPostCode', label: 'Present Post Code', defaultVisible: false, minWidthClass: 'min-w-[145px]', flexGrow: true, kind: 'digits', maxLength: 10 },
  { key: 'permanentPostCode', label: 'Permanent Post Code', defaultVisible: false, minWidthClass: 'min-w-[155px]', flexGrow: true, kind: 'digits', maxLength: 10 },
];

const DEFAULT_VISIBLE_KEYS: OtherColumnKey[] = COLUMNS.filter((c) => c.defaultVisible).map(
  (c) => c.key
);

const COLUMN_MAP = new Map<OtherColumnKey, ColumnDef>(COLUMNS.map((c) => [c.key, c]));

const ROWS_OPTIONS: SelectOption[] = [
  { value: '10', label: '10' },
  { value: '15', label: '15' },
  { value: '25', label: '25' },
  { value: '50', label: '50' },
  { value: '100', label: '100' },
];

const PHONE_KEYS: OtherColumnKey[] = ['studentMobile', 'fatherPhone', 'motherPhone', 'guardianPhone'];
const NID_KEYS: OtherColumnKey[] = ['birthRegNo', 'fatherNid', 'motherNid', 'guardianNid'];
const DIGIT_KEYS: OtherColumnKey[] = [
  'roll',
  'fatherIncome',
  'motherIncome',
  'guardianYearlyIncome',
  'presentPostCode',
  'permanentPostCode',
];
const NAME_KEYS: OtherColumnKey[] = [
  'name',
  'nameBn',
  'fatherName',
  'fatherNameBn',
  'motherName',
  'motherNameBn',
  'guardianName',
];

function sortByRollThenName(a: StudentRecord, b: StudentRecord): number {
  const rA = Number(a.roll);
  const rB = Number(b.roll);
  if (a.roll && b.roll && !Number.isNaN(rA) && !Number.isNaN(rB) && rA !== rB) {
    return rA - rB;
  }
  if (a.roll && !b.roll) return -1;
  if (!a.roll && b.roll) return 1;
  return a.name.localeCompare(b.name);
}

function getRawFieldValue(s: StudentRecord, key: OtherColumnKey): string {
  const val = s[key as keyof StudentRecord];
  return typeof val === 'string' ? val : val == null ? '' : String(val);
}

function getDisplayValue(s: StudentRecord, key: OtherColumnKey): string {
  const raw = getRawFieldValue(s, key);
  if (raw) return raw;
  if (key === 'nameBn' && s.name) return transliterateEnToBn(s.name);
  if (key === 'fatherNameBn' && s.fatherName) return transliterateEnToBn(s.fatherName);
  if (key === 'motherNameBn' && s.motherName) return transliterateEnToBn(s.motherName);
  return '';
}

function compressPhotoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please choose a valid image file (JPG, PNG, or WebP).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format.'));
      img.onload = () => {
        const maxW = 140;
        const maxH = 160;
        let w = img.width;
        let h = img.height;
        const ratio = Math.min(maxW / w, maxH / h, 1);
        w = Math.max(1, Math.round(w * ratio));
        h = Math.max(1, Math.round(h * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas is unavailable in this browser.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.65));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function sanitizeFieldInput(col: ColumnDef, raw: string): string {
  switch (col.kind) {
    case 'studentCode':
      return sanitizeDigitsOnly(raw, 6);
    case 'phone':
      return sanitizePhoneInput(raw);
    case 'nid':
      return sanitizeDigitsOnly(raw, 17);
    case 'digits':
      return sanitizeDigitsOnly(raw, col.maxLength);
    case 'name':
    case 'nameBn':
      return sanitizeNameOnly(raw);
    default:
      return raw;
  }
}

interface TealSelectProps {
  label?: string;
  value: string;
  placeholder: string;
  options: SelectOption[];
  disabled?: boolean;
  clearable?: boolean;
  openUpward?: boolean;
  onChange: (value: string) => void;
  containerClassName?: string;
}

const TealSelect: React.FC<TealSelectProps> = ({
  label,
  value,
  placeholder,
  options,
  disabled = false,
  clearable = true,
  openUpward = false,
  onChange,
  containerClassName = '',
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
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
    <div ref={rootRef} className={`relative ${containerClassName}`}>
      {label && (
        <div className="text-[14px] leading-[22px] text-[#12343a] mb-[5px] truncate">
          {label}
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
              <circle
                cx="12"
                cy="12"
                r="10"
                stroke="#000000"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M15 9L9 15M9 9L15 15"
                stroke="#000000"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}

        <motion.div
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="ml-1 shrink-0 flex items-center justify-center h-6 w-6"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path
              d="M6 9L12 15L18 9"
              stroke="#075a54"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </motion.div>
      </div>

      <AnimatePresence>
        {open && !disabled && (
          <motion.div
            initial={{ opacity: 0, y: openUpward ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: openUpward ? 4 : -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className={`absolute left-0 right-0 z-50 bg-white border border-[#b9ddd5] rounded-[8px] shadow-[0_10px_28px_rgba(3,49,47,0.14)] max-h-[240px] overflow-y-auto py-1 ${
              openUpward ? 'bottom-[calc(100%+4px)]' : 'top-[calc(100%+4px)]'
            }`}
          >
            {options.length === 0 ? (
              <div className="px-3.5 py-2.5 text-[13px] text-[#86aaa6]">
                No options available
              </div>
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
                    className={`w-full text-left px-3.5 py-2 text-[13.5px] transition-colors cursor-pointer ${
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
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

interface CheckBoxProps {
  checked: boolean;
  onDark?: boolean;
  size?: 'sm' | 'md';
  ariaLabel?: string;
  onChange: (checked: boolean) => void;
}

const CheckBox: React.FC<CheckBoxProps> = ({
  checked,
  onDark = false,
  size = 'md',
  ariaLabel,
  onChange,
}) => {
  const dim = size === 'sm' ? 'w-[17px] h-[17px]' : 'w-[18px] h-[18px]';
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="flex items-center justify-center cursor-pointer select-none focus:outline-none shrink-0"
    >
      <span
        className={`${dim} rounded-[5px] border-[1.5px] flex items-center justify-center transition-colors ${
          checked
            ? 'bg-[#10b981] border-[#10b981]'
            : onDark
            ? 'bg-white border-[#b9ddd5]'
            : 'bg-transparent border-[#b9ddd5] hover:border-[#0f8f7f]'
        }`}
      >
        {checked && (
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
            <path
              d="M2.2 6.2L4.8 8.8L9.8 3.4"
              stroke="#ffffff"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </span>
    </button>
  );
};

const SmallPhotoPlaceholder: React.FC = () => (
  <div className="w-[46px] h-[52px] rounded-[6px] bg-[#eef8f5] border border-[#b9ddd5] flex items-center justify-center shrink-0">
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="8" r="4" stroke="#0f8f7f" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 20C5 16.6863 8.13401 14 12 14C15.866 14 19 16.6863 19 20" stroke="#0f8f7f" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </div>
);

export const StudentOtherInfoPage: React.FC<StudentOtherInfoPageProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  students,
  onStudentsUpdated,
}) => {
  const savedShared = useMemo(() => loadSharedUpdateFilter(institute.id), [institute.id]);
  const defaultYear = savedShared?.year || masterConfig.activeYear || masterConfig.academicYears[0] || '';
  const defaultDept = savedShared?.dept || masterConfig.departments[0] || '';
  const defaultCombo = savedShared?.comboKey || '';

  // Filter Card state
  const [fYear, setFYear] = useState<string>(defaultYear);
  const [fDept, setFDept] = useState<string>(defaultDept);
  const [fComboKey, setFComboKey] = useState<string>(defaultCombo);
  const [appliedFilter, setAppliedFilter] = useState<{
    year: string;
    dept: string;
    comboKey: string;
  } | null>(
    defaultYear && defaultDept && defaultCombo
      ? { year: defaultYear, dept: defaultDept, comboKey: defaultCombo }
      : null
  );

  // Visible columns (exact 8 defaults out of 63)
  const [visibleKeys, setVisibleKeys] = useState<OtherColumnKey[]>(DEFAULT_VISIBLE_KEYS);

  // Table state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [drafts, setDrafts] = useState<Record<string, Partial<Record<OtherColumnKey, string>>>>({});
  const [keyword, setKeyword] = useState<string>('');
  const [rowsPerPage, setRowsPerPage] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [saving, setSaving] = useState<boolean>(false);
  const [generatingPdf, setGeneratingPdf] = useState<boolean>(false);

  // Hidden inputs for Excel import & per-cell photo upload
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const pendingPhotoTargetRef = useRef<{ id: string; key: OtherColumnKey } | null>(null);

  const [stagedExcel, setStagedExcel] = useState<{
    fileName: string;
    updates: Record<string, Partial<Record<OtherColumnKey, string>>>;
    skipped: number;
  } | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 6500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  // Build Class-Shift-Section combos for currently selected year & department
  const allCombos = useMemo<PlacementCombo[]>(() => {
    const map = new Map<string, PlacementCombo>();
    const mappingRows = mappingsConfig?.rows || [];
    if (mappingRows.length > 0) {
      for (const row of mappingRows) {
        if (row.active === false) continue;
        if (fYear && row.academicYear && row.academicYear !== fYear) continue;
        if (fDept && row.department && row.department !== fDept) continue;
        const shiftName = row.shift || masterConfig.shifts[0] || '';
        const secs = row.sections?.length ? row.sections : masterConfig.sections;
        for (const sec of secs) {
          const key = `${row.className}|||${shiftName}|||${sec}`;
          if (!map.has(key)) {
            map.set(key, {
              key,
              label: `${row.className} - ${shiftName} - ${sec}`,
              className: row.className,
              shift: shiftName,
              section: sec,
            });
          }
        }
      }
    }
    if (map.size === 0) {
      for (const cls of masterConfig.classes) {
        for (const sh of masterConfig.shifts) {
          for (const sec of masterConfig.sections) {
            const key = `${cls}|||${sh}|||${sec}`;
            if (!map.has(key)) {
              map.set(key, {
                key,
                label: `${cls} - ${sh} - ${sec}`,
                className: cls,
                shift: sh,
                section: sec,
              });
            }
          }
        }
      }
    }
    for (const st of students) {
      if (fYear && st.academicYear !== fYear) continue;
      if (fDept && st.department !== fDept) continue;
      if (!st.className) continue;
      const sh = st.shift || '';
      const sec = st.section || '';
      const key = `${st.className}|||${sh}|||${sec}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          label: [st.className, sh, sec].filter(Boolean).join(' - '),
          className: st.className,
          shift: sh,
          section: sec,
        });
      }
    }
    return Array.from(map.values());
  }, [
    mappingsConfig,
    masterConfig.classes,
    masterConfig.shifts,
    masterConfig.sections,
    fYear,
    fDept,
    students,
  ]);

  useEffect(() => {
    if (fComboKey && !allCombos.some((c) => c.key === fComboKey)) {
      setFComboKey('');
    }
  }, [allCombos, fComboKey]);

  const yearOptions = useMemo<SelectOption[]>(
    () => masterConfig.academicYears.map((y) => ({ value: y, label: y })),
    [masterConfig.academicYears]
  );
  const deptOptions = useMemo<SelectOption[]>(
    () => masterConfig.departments.map((d) => ({ value: d, label: d })),
    [masterConfig.departments]
  );
  const comboOptions = useMemo<SelectOption[]>(
    () => allCombos.map((c) => ({ value: c.key, label: c.label })),
    [allCombos]
  );

  const canSearch = Boolean(fYear && fDept && fComboKey);

  const handleSearch = () => {
    if (!canSearch) return;
    setAppliedFilter({ year: fYear, dept: fDept, comboKey: fComboKey });
    saveSharedUpdateFilter(institute.id, { year: fYear, dept: fDept, comboKey: fComboKey });
    setSelectedIds(new Set());
    setDrafts({});
    setStagedExcel(null);
    setPage(1);
    setFeedback(null);
  };

  const visibleColumns = useMemo<ColumnDef[]>(
    () => COLUMNS.filter((c) => visibleKeys.includes(c.key)),
    [visibleKeys]
  );

  const toggleColumn = (key: OtherColumnKey) => {
    setVisibleKeys((prev) =>
      prev.includes(key)
        ? prev.filter((k) => k !== key)
        : COLUMNS.map((c) => c.key).filter((k) => k === key || prev.includes(k))
    );
  };

  const handleSelectAllColumns = () => {
    setVisibleKeys(COLUMNS.map((c) => c.key));
  };

  const handleClearAllColumns = () => {
    setVisibleKeys([]);
  };

  const getCellValue = (s: StudentRecord, key: OtherColumnKey): string => {
    const d = drafts[s.id];
    if (d && Object.prototype.hasOwnProperty.call(d, key)) {
      return d[key] ?? '';
    }
    return getDisplayValue(s, key);
  };

  const setDraftValue = (s: StudentRecord, key: OtherColumnKey, raw: string) => {
    const col = COLUMN_MAP.get(key);
    const value = col ? sanitizeFieldInput(col, raw) : raw;

    setDrafts((prev) => {
      const existing = { ...(prev[s.id] || {}) };
      existing[key] = value;

      // Auto English -> Bangla transliteration for student / father / mother names
      if (key === 'name') {
        const currentBn = existing.nameBn ?? s.nameBn ?? '';
        if (!currentBn || currentBn === transliterateEnToBn(s.name || '')) {
          existing.nameBn = transliterateEnToBn(value);
        }
      } else if (key === 'fatherName') {
        const currentBn = existing.fatherNameBn ?? s.fatherNameBn ?? '';
        if (!currentBn || currentBn === transliterateEnToBn(s.fatherName || '')) {
          existing.fatherNameBn = transliterateEnToBn(value);
        }
      } else if (key === 'motherName') {
        const currentBn = existing.motherNameBn ?? s.motherNameBn ?? '';
        if (!currentBn || currentBn === transliterateEnToBn(s.motherName || '')) {
          existing.motherNameBn = transliterateEnToBn(value);
        }
      }

      return { ...prev, [s.id]: existing };
    });

    setSelectedIds((prev) => {
      if (prev.has(s.id)) return prev;
      const next = new Set(prev);
      next.add(s.id);
      return next;
    });
  };

  const triggerPhotoUpload = (id: string, key: OtherColumnKey) => {
    pendingPhotoTargetRef.current = { id, key };
    photoInputRef.current?.click();
  };

  const handlePhotoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = pendingPhotoTargetRef.current;
    pendingPhotoTargetRef.current = null;
    if (!file || !target) return;
    try {
      const dataUrl = await compressPhotoFile(file);
      const student = students.find((st) => st.id === target.id);
      if (student) {
        setDraftValue(student, target.key, dataUrl);
        setFeedback({ type: 'success', text: 'Photo ready. Click "Update" to save.' });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to process image.',
      });
    }
  };

  // Filtered students
  const filteredStudents = useMemo<StudentRecord[]>(() => {
    if (!appliedFilter || !appliedFilter.year || !appliedFilter.dept || !appliedFilter.comboKey) {
      return [];
    }
    const [cls, sh, sec] = appliedFilter.comboKey.split('|||');
    const q = keyword.trim().toLowerCase();

    return students
      .filter((s) => {
        if (s.academicYear !== appliedFilter.year) return false;
        if (s.department !== appliedFilter.dept) return false;
        if (s.className !== cls) return false;
        if (sh && (s.shift || '') !== sh) return false;
        if (sec && (s.section || '') !== sec) return false;
        if (q) {
          const hay = [
            s.studentCode,
            s.name,
            s.nameBn || '',
            s.roll,
            s.gender,
            s.religion,
            s.fatherName || '',
            s.fatherNameBn || '',
            s.fatherPhone || '',
            s.motherName || '',
            s.motherNameBn || '',
            s.motherPhone || '',
            s.guardianName || '',
            s.guardianPhone || '',
            s.birthRegNo || '',
            s.presentAddress || '',
            s.permanentAddress || '',
            s.email || '',
            s.studentMobile || '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(sortByRollThenName);
  }, [appliedFilter, students, keyword]);

  const totalCount = filteredStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const pageStartIdx = (page - 1) * rowsPerPage;
  const pageStudents = useMemo(
    () => filteredStudents.slice(pageStartIdx, pageStartIdx + rowsPerPage),
    [filteredStudents, pageStartIdx, rowsPerPage]
  );

  const rangeStart = totalCount === 0 ? 0 : pageStartIdx + 1;
  const rangeEnd = Math.min(pageStartIdx + rowsPerPage, totalCount);

  const allPageSelected =
    pageStudents.length > 0 && pageStudents.every((s) => selectedIds.has(s.id));

  const toggleSelectAllPage = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const s of pageStudents) {
        if (checked) next.add(s.id);
        else next.delete(s.id);
      }
      return next;
    });
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleClearAll = () => {
    setSelectedIds(new Set());
    setDrafts({});
    setStagedExcel(null);
    setKeyword('');
    setPage(1);
    setFeedback(null);
  };

  // Validate a batch of drafted student patches against all portal-wide rules
  const validateAndBuildUpdates = (
    draftMap: Record<string, Partial<Record<OtherColumnKey, string>>>,
    targetIds: string[]
  ): { updates: Array<{ id: string; patch: Partial<StudentRecord> }>; error?: string } => {
    const proposedCodes = new Map<string, string>();
    const updates: Array<{ id: string; patch: Partial<StudentRecord> }> = [];

    for (const id of targetIds) {
      const student = students.find((st) => st.id === id);
      if (!student) continue;
      const d = draftMap[id];
      if (!d) continue;

      const patch: Partial<StudentRecord> = {};
      let changed = false;

      for (const [k, rawVal] of Object.entries(d) as Array<[OtherColumnKey, string | undefined]>) {
        if (rawVal === undefined) continue;
        const val = String(rawVal).trim();
        const col = COLUMN_MAP.get(k);
        if (!col) continue;

        // 1. Student ID: strictly 6 digits
        if (k === 'studentCode') {
          if (!isValidSixDigitStudentCode(val)) {
            return {
              updates: [],
              error: `Student ID for ${student.name} must be strictly 6 digits.`,
            };
          }
          proposedCodes.set(student.id, val);
        }

        // 2. Mobile numbers: strictly 11 digits (required for guardianPhone if modified, or non-empty optional phones)
        if (PHONE_KEYS.includes(k)) {
          if (val !== '' && !isValidPhone11(val)) {
            return {
              updates: [],
              error: `${col.label} for ${student.name} must be strictly 11 digits.`,
            };
          }
          if (k === 'guardianPhone' && val !== '' && !isValidPhone11(val)) {
            return {
              updates: [],
              error: `Guardian Mobile for ${student.name} must be strictly 11 digits.`,
            };
          }
        }

        // 3. NID / Birth Registration No.: digits only, max 17
        if (NID_KEYS.includes(k) && val !== '') {
          if (!/^\d+$/.test(val) || val.length > 17) {
            return {
              updates: [],
              error: `${col.label} for ${student.name} must be digits only and at most 17 digits.`,
            };
          }
        }

        // 4. Digits-only numeric fields
        if (DIGIT_KEYS.includes(k) && val !== '') {
          if (!/^\d+$/.test(val)) {
            return {
              updates: [],
              error: `${col.label} for ${student.name} must contain digits only.`,
            };
          }
        }

        // 5. Pure name fields: no digits (English or Bangla)
        if (NAME_KEYS.includes(k) && val !== '' && hasDigitsInName(val)) {
          return {
            updates: [],
            error: `${col.label} for ${student.name} cannot contain numbers.`,
          };
        }

        // 6. Required student name
        if (k === 'name' && !val) {
          return {
            updates: [],
            error: `Student Name cannot be empty.`,
          };
        }

        const prevVal = getRawFieldValue(student, k).trim();
        if (val !== prevVal) {
          (patch as Record<string, string>)[k] = val;
          changed = true;
        }
      }

      if (changed) {
        updates.push({ id: student.id, patch });
      }
    }

    // Check global Student ID uniqueness if any Student ID was edited
    if (proposedCodes.size > 0) {
      const seenBatch = new Map<string, string>();
      for (const [id, code] of proposedCodes.entries()) {
        const owner = students.find((st) => st.id === id);
        if (seenBatch.has(code)) {
          return {
            updates: [],
            error: `Duplicate Student ID "${code}" found for ${seenBatch.get(code)} and ${owner?.name || 'student'}.`,
          };
        }
        seenBatch.set(code, owner?.name || id);
      }

      for (const [id, code] of proposedCodes.entries()) {
        const conflict = students.find((other) => {
          if (other.id === id) return false;
          const otherCode = proposedCodes.has(other.id)
            ? proposedCodes.get(other.id)!
            : (other.studentCode || '').trim();
          return otherCode === code;
        });
        if (conflict) {
          return {
            updates: [],
            error: `Student ID "${code}" is already assigned to ${conflict.name}.`,
          };
        }
      }
    }

    return { updates };
  };

  // Update button — save inline changes for selected rows
  const handleUpdate = async () => {
    if (!canEdit || selectedIds.size === 0 || saving) return;
    const targetIds = Array.from(selectedIds);
    const { updates, error } = validateAndBuildUpdates(drafts, targetIds);
    if (error) {
      setFeedback({ type: 'error', text: error });
      return;
    }

    if (updates.length === 0) {
      setFeedback({
        type: 'success',
        text: 'No changes detected for the selected student(s).',
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await bulkUpdateStudents(institute, currentUid, updates);
      onStudentsUpdated(allStudents, nextStats);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const u of updates) delete next[u.id];
        return next;
      });
      setSelectedIds(new Set());
      setFeedback({
        type: 'success',
        text: `Updated other info for ${updates.length} student(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update student other info.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Export Excel (.xlsx)
  const handleExportExcel = () => {
    if (!filteredStudents.length) return;
    const exportCols = (visibleColumns.length ? visibleColumns : COLUMNS).filter(
      (c) => c.kind !== 'photo'
    );
    const headers = ['SL', ...exportCols.map((c) => c.label)];
    const rows = filteredStudents.map((s, idx) => [
      idx + 1,
      ...exportCols.map((c) => getCellValue(s, c.key)),
    ]);

    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    ws['!cols'] = [
      { wch: 6 },
      ...exportCols.map((col, colIdx) => {
        let maxLen = col.label.length;
        for (const r of rows) {
          const len = String(r[colIdx + 1] ?? '').length;
          if (len > maxLen) maxLen = len;
        }
        return { wch: Math.min(42, Math.max(12, maxLen + 3)) };
      }),
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Student Other Info');
    XLSX.writeFile(wb, `student-other-info-${appliedFilter?.year || 'all'}.xlsx`);
    setFeedback({
      type: 'success',
      text: `Exported ${filteredStudents.length} student record(s) to Excel.`,
    });
  };

  // Profile button — Bangla-safe A4 PDF profile summary for selected student(s)
  const handleDownloadProfiles = async () => {
    if (selectedIds.size === 0 || generatingPdf) return;
    const targets = filteredStudents.filter((s) => selectedIds.has(s.id));
    if (targets.length === 0) return;

    setGeneratingPdf(true);
    setFeedback(null);

    const host = document.createElement('div');
    host.style.position = 'fixed';
    host.style.left = '-10000px';
    host.style.top = '0';
    host.style.width = '794px';
    host.style.background = '#ffffff';
    host.style.zIndex = '-1';
    host.style.fontFamily = "'Noto Sans Bengali', 'Hind Siliguri', 'Segoe UI', Arial, sans-serif";
    document.body.appendChild(host);

    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas-pro'),
        import('jspdf'),
      ]);

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 8;

      const buildSection = (titleText: string, fields: Array<[string, string]>) => {
        const sec = document.createElement('div');
        sec.style.marginTop = '14px';
        sec.style.border = '1px solid #b9ddd5';
        sec.style.borderRadius = '8px';
        sec.style.overflow = 'hidden';

        const head = document.createElement('div');
        head.textContent = titleText;
        head.style.background = '#075a54';
        head.style.color = '#ffffff';
        head.style.padding = '6px 12px';
        head.style.fontSize = '12px';
        head.style.fontWeight = '700';
        sec.appendChild(head);

        const grid = document.createElement('div');
        grid.style.display = 'grid';
        grid.style.gridTemplateColumns = '1fr 1fr';
        grid.style.background = '#ffffff';

        fields.forEach(([label, val], idx) => {
          const cell = document.createElement('div');
          cell.style.padding = '6px 10px';
          cell.style.borderTop = idx >= 2 ? '1px solid #e1f5f0' : 'none';
          cell.style.borderRight = idx % 2 === 0 ? '1px solid #e1f5f0' : 'none';
          cell.style.display = 'flex';
          cell.style.justifyContent = 'space-between';
          cell.style.gap = '8px';
          cell.style.fontSize = '11px';

          const lb = document.createElement('span');
          lb.textContent = label;
          lb.style.color = '#476b69';
          lb.style.fontWeight = '600';

          const vl = document.createElement('span');
          vl.textContent = val || '—';
          vl.style.color = '#03312f';
          vl.style.textAlign = 'right';
          vl.style.wordBreak = 'break-word';

          cell.appendChild(lb);
          cell.appendChild(vl);
          grid.appendChild(cell);
        });

        sec.appendChild(grid);
        return sec;
      };

      for (let i = 0; i < targets.length; i += 1) {
        const s = targets[i];
        host.textContent = '';

        const sheet = document.createElement('div');
        sheet.style.width = '794px';
        sheet.style.padding = '26px 30px';
        sheet.style.boxSizing = 'border-box';
        sheet.style.background = '#ffffff';
        sheet.style.color = '#03312f';

        const banner = document.createElement('div');
        banner.style.background = 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)';
        banner.style.color = '#ffffff';
        banner.style.padding = '16px 20px';
        banner.style.borderRadius = '10px';
        banner.style.display = 'flex';
        banner.style.alignItems = 'center';
        banner.style.justifyContent = 'space-between';

        const info = document.createElement('div');
        const instTitle = document.createElement('div');
        instTitle.textContent = institute.name;
        instTitle.style.fontSize = '20px';
        instTitle.style.fontWeight = '700';
        const subTitle = document.createElement('div');
        subTitle.textContent = `Student Profile  •  ${s.className} (${s.shift || '—'} - ${s.section || '—'})  •  Year ${s.academicYear}`;
        subTitle.style.fontSize = '11.5px';
        subTitle.style.opacity = '0.9';
        subTitle.style.marginTop = '4px';
        info.appendChild(instTitle);
        info.appendChild(subTitle);
        banner.appendChild(info);

        if (s.photoUrl) {
          const img = document.createElement('img');
          img.src = s.photoUrl;
          img.style.width = '64px';
          img.style.height = '74px';
          img.style.objectFit = 'cover';
          img.style.borderRadius = '6px';
          img.style.border = '2px solid #ffffff';
          banner.appendChild(img);
        }
        sheet.appendChild(banner);

        sheet.appendChild(
          buildSection('Basic & Academic Information', [
            ['Student ID', getCellValue(s, 'studentCode')],
            ['Class Roll', getCellValue(s, 'roll')],
            ['Student Name', getCellValue(s, 'name')],
            ['Student Name (Bangla)', getCellValue(s, 'nameBn')],
            ['Gender', getCellValue(s, 'gender')],
            ['Religion', getCellValue(s, 'religion')],
            ['Blood Group', getCellValue(s, 'bloodGroup')],
            ['Date of Birth', getCellValue(s, 'dateOfBirth')],
            ['Birth Registration No.', getCellValue(s, 'birthRegNo')],
            ['Marital Status', getCellValue(s, 'maritalStatus')],
            ['Student Mobile', getCellValue(s, 'studentMobile')],
            ['Student Email', getCellValue(s, 'email')],
            ['Student Type', getCellValue(s, 'studentType')],
            ['Residential Type', getCellValue(s, 'residentialType')],
            ['Nationality', getCellValue(s, 'nationality')],
            ['Admission Date', getCellValue(s, 'admissionDate')],
            ['Student Height', getCellValue(s, 'studentHeight')],
            ['Student Weight', getCellValue(s, 'studentWeight')],
            ['Special Disease', getCellValue(s, 'specialDisease')],
            ['Group', s.group || ''],
          ])
        );

        sheet.appendChild(
          buildSection('Father Information', [
            ['Father Name', getCellValue(s, 'fatherName')],
            ['Father Name (Bangla)', getCellValue(s, 'fatherNameBn')],
            ['Father Mobile', getCellValue(s, 'fatherPhone')],
            ['Father Email', getCellValue(s, 'fatherEmail')],
            ['Father NID', getCellValue(s, 'fatherNid')],
            ['Father Profession', getCellValue(s, 'fatherProfession')],
            ['Father Education', getCellValue(s, 'fatherEducation')],
            ['Father Income', getCellValue(s, 'fatherIncome')],
            ['Father Address', getCellValue(s, 'fatherAddress')],
            ['', ''],
          ])
        );

        sheet.appendChild(
          buildSection('Mother Information', [
            ['Mother Name', getCellValue(s, 'motherName')],
            ['Mother Name (Bangla)', getCellValue(s, 'motherNameBn')],
            ['Mother Mobile', getCellValue(s, 'motherPhone')],
            ['Mother Email', getCellValue(s, 'motherEmail')],
            ['Mother NID', getCellValue(s, 'motherNid')],
            ['Mother Profession', getCellValue(s, 'motherProfession')],
            ['Mother Education', getCellValue(s, 'motherEducation')],
            ['Mother Income', getCellValue(s, 'motherIncome')],
            ['Mother Address', getCellValue(s, 'motherAddress')],
            ['', ''],
          ])
        );

        sheet.appendChild(
          buildSection('Guardian Information', [
            ['Guardian Name', getCellValue(s, 'guardianName')],
            ['Relationship', getCellValue(s, 'guardianRelationship')],
            ['Guardian Mobile', getCellValue(s, 'guardianPhone')],
            ['Guardian Email', getCellValue(s, 'guardianEmail')],
            ['Guardian NID', getCellValue(s, 'guardianNid')],
            ['Occupation', getCellValue(s, 'guardianOccupation')],
            ['Education', getCellValue(s, 'guardianEducation')],
            ['Yearly Income', getCellValue(s, 'guardianYearlyIncome')],
            ['Property', getCellValue(s, 'guardianProperty')],
            ['', ''],
          ])
        );

        sheet.appendChild(
          buildSection('Address Information', [
            ['Present Division', getCellValue(s, 'presentDivision')],
            ['Permanent Division', getCellValue(s, 'permanentDivision')],
            ['Present District', getCellValue(s, 'presentDistrict')],
            ['Permanent District', getCellValue(s, 'permanentDistrict')],
            ['Present Upazila', getCellValue(s, 'presentUpazila')],
            ['Permanent Upazila', getCellValue(s, 'permanentUpazila')],
            ['Present Post Office', getCellValue(s, 'presentPostOffice')],
            ['Permanent Post Office', getCellValue(s, 'permanentPostOffice')],
            ['Present Police Station', getCellValue(s, 'presentPoliceStation')],
            ['Permanent Police Station', getCellValue(s, 'permanentPoliceStation')],
            ['Present Post Code', getCellValue(s, 'presentPostCode')],
            ['Permanent Post Code', getCellValue(s, 'permanentPostCode')],
            ['Present Address', getCellValue(s, 'presentAddress')],
            ['Permanent Address', getCellValue(s, 'permanentAddress')],
          ])
        );

        host.appendChild(sheet);

        const canvas = await html2canvas(sheet, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
        });
        const imgData = canvas.toDataURL('image/png');
        const availW = pageW - margin * 2;
        const availH = pageH - margin * 2;
        const ratio = Math.min(availW / canvas.width, availH / canvas.height);
        const renderW = canvas.width * ratio;
        const renderH = canvas.height * ratio;
        const offsetX = (pageW - renderW) / 2;

        if (i > 0) pdf.addPage();
        pdf.addImage(imgData, 'PNG', offsetX, margin, renderW, renderH);
      }

      const fileName =
        targets.length === 1
          ? `student-profile-${targets[0].studentCode || targets[0].roll || 'record'}.pdf`
          : `student-profiles-${targets.length}.pdf`;
      pdf.save(fileName);
      setFeedback({
        type: 'success',
        text: `Downloaded profile PDF for ${targets.length} student(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to generate profile PDF.',
      });
    } finally {
      host.remove();
      setGeneratingPdf(false);
    }
  };

  // Add Excel File — stage updates matching Student ID / Class Roll / Student Name
  const handleExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, { header: 1, defval: '' });

      if (aoa.length < 2) {
        setFeedback({
          type: 'error',
          text: 'The selected file must contain a header row and at least one student row.',
        });
        return;
      }

      const norm = (v: unknown) =>
        String(v ?? '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');

      const rawHeaders = aoa[0].map((h) => String(h ?? '').trim());
      const normHeaders = rawHeaders.map(norm);

      // Map spreadsheet headers to column definitions
      const headerColMap = new Map<number, ColumnDef>();
      normHeaders.forEach((nh, idx) => {
        if (!nh || nh === 'sl' || nh === 'serial') return;
        const matchedCol = COLUMNS.find(
          (c) => c.kind !== 'photo' && (norm(c.label) === nh || norm(c.key) === nh)
        );
        if (matchedCol) headerColMap.set(idx, matchedCol);
      });

      const idColIdx = normHeaders.findIndex((h) =>
        ['studentid', 'studentcode', 'id'].includes(h)
      );
      const rollColIdx = normHeaders.findIndex((h) => ['classroll', 'roll', 'rollno'].includes(h));
      const nameColIdx = normHeaders.findIndex((h) => ['studentname', 'name'].includes(h));

      if (headerColMap.size === 0) {
        setFeedback({
          type: 'error',
          text: 'No matching Student Other Info columns were found in the spreadsheet header.',
        });
        return;
      }

      const stagedUpdates: Record<string, Partial<Record<OtherColumnKey, string>>> = {};
      let skipped = 0;

      for (let i = 1; i < aoa.length; i += 1) {
        const row = aoa[i];
        if (!row || row.every((c) => String(c ?? '').trim() === '')) continue;

        const idVal = idColIdx >= 0 ? String(row[idColIdx] ?? '').trim() : '';
        const rollVal = rollColIdx >= 0 ? String(row[rollColIdx] ?? '').trim() : '';
        const nameVal = nameColIdx >= 0 ? String(row[nameColIdx] ?? '').trim().toLowerCase() : '';

        let matched: StudentRecord | undefined;
        if (idVal) matched = filteredStudents.find((s) => s.studentCode === idVal);
        if (!matched && rollVal) matched = filteredStudents.find((s) => s.roll === rollVal);
        if (!matched && nameVal) {
          matched = filteredStudents.find((s) => s.name.trim().toLowerCase() === nameVal);
        }

        if (!matched) {
          skipped += 1;
          continue;
        }

        const patch: Partial<Record<OtherColumnKey, string>> = {};
        headerColMap.forEach((col, colIdx) => {
          const cellRaw = String(row[colIdx] ?? '').trim();
          if (cellRaw !== '') {
            patch[col.key] = sanitizeFieldInput(col, cellRaw);
          }
        });

        if (Object.keys(patch).length > 0) {
          stagedUpdates[matched.id] = patch;
        } else {
          skipped += 1;
        }
      }

      const count = Object.keys(stagedUpdates).length;
      if (count === 0) {
        setStagedExcel(null);
        setFeedback({
          type: 'error',
          text: 'No rows matched the current filtered students.',
        });
        return;
      }

      setStagedExcel({ fileName: file.name, updates: stagedUpdates, skipped });
      setDrafts((prev) => {
        const next = { ...prev };
        for (const [id, patch] of Object.entries(stagedUpdates)) {
          next[id] = { ...(next[id] || {}), ...patch };
        }
        return next;
      });
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of Object.keys(stagedUpdates)) next.add(id);
        return next;
      });
      setFeedback({
        type: 'success',
        text: `Staged ${count} student row(s) from "${file.name}"${
          skipped ? ` (${skipped} skipped)` : ''
        }. Click "Upload Excel" to save.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to read Excel file.',
      });
    }
  };

  // Upload Excel — validate & save staged updates
  const handleUploadExcel = async () => {
    if (!canEdit || !stagedExcel || saving) return;
    const targetIds = Object.keys(stagedExcel.updates);
    const { updates, error } = validateAndBuildUpdates(stagedExcel.updates, targetIds);
    if (error) {
      setFeedback({ type: 'error', text: error });
      return;
    }

    if (updates.length === 0) {
      setStagedExcel(null);
      setFeedback({ type: 'success', text: 'All staged values already match current records.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await bulkUpdateStudents(institute, currentUid, updates);
      onStudentsUpdated(allStudents, nextStats);
      setStagedExcel(null);
      setDrafts({});
      setSelectedIds(new Set());
      setFeedback({
        type: 'success',
        text: `Uploaded and saved other info for ${updates.length} student(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to upload Excel updates.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Pagination page numbers
  const visiblePageNumbers = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const start = Math.max(1, Math.min(page - 2, totalPages - 4));
    const end = Math.min(totalPages, start + 4);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }, [page, totalPages]);

  const updateDisabled = !canEdit || selectedIds.size === 0 || saving;
  const profileDisabled = selectedIds.size === 0 || generatingPdf;
  const uploadExcelDisabled = !canEdit || !stagedExcel || saving;

  return (
    <div className="bg-[#eef8f5] min-h-full pb-8">
      {/* Hidden file inputs */}
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleExcelFileSelected}
        className="hidden"
      />
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        onChange={handlePhotoFileSelected}
        className="hidden"
      />

      {/* Notification Banner */}
      <AnimatePresence>
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className={`mb-4 rounded-[10px] border px-4 py-3 flex items-center justify-between gap-3 text-[13.5px] font-medium ${
              feedback.type === 'success'
                ? 'bg-[#e5f8f4] border-[#5dcbbb] text-[#044642]'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-[#0f8f7f] shrink-0" />
              ) : (
                <X className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Card 1: Top Filter Card */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px]">
        <div className="relative mt-[19.5px]">
          {/* Floating Gradient Badge */}
          <div
            className="absolute top-[-19.5px] left-[17px] max-w-[90%] h-[39px] rounded-[6px] px-[24.5px] flex items-center justify-center overflow-hidden select-none z-10"
            style={{
              background: 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)',
            }}
          >
            <span className="text-white text-[14px] font-semibold whitespace-nowrap">
              Student Other Info
            </span>
          </div>

          {/* Inner Filter Box */}
          <div className="border border-[#b9ddd5] rounded-[8px] bg-white pt-[24px] px-[16px] pb-[10px]">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-x-[14px]">
              <div className="mb-[14px]">
                <TealSelect
                  label="Academic Year"
                  placeholder="Academic Year"
                  value={fYear}
                  options={yearOptions}
                  onChange={(val) => {
                    setFYear(val);
                    setFComboKey('');
                  }}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Select department"
                  placeholder="Department"
                  value={fDept}
                  options={deptOptions}
                  onChange={(val) => {
                    setFDept(val);
                    setFComboKey('');
                  }}
                />
              </div>

              <div className="mb-[14px]">
                <TealSelect
                  label="Class-Shift-Section"
                  placeholder="Select class-shift-section"
                  value={fComboKey}
                  options={comboOptions}
                  disabled={!fDept}
                  onChange={(val) => setFComboKey(val)}
                />
              </div>

              <div className="md:mt-[27px] mb-[14px]">
                <button
                  type="button"
                  disabled={!canSearch}
                  onClick={handleSearch}
                  className={`min-h-[43px] w-full md:w-auto px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[14px] font-semibold transition-opacity select-none ${
                    canSearch
                      ? 'opacity-100 cursor-pointer hover:opacity-95'
                      : 'opacity-60 cursor-not-allowed'
                  }`}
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
        </div>
      </div>

      {/* Empty State before valid Search OR Main Card */}
      {!appliedFilter ? (
        <div className="p-8 mt-[28px] bg-white border border-[#b9ddd5] rounded-[12px] flex flex-col items-center justify-center text-center">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none">
            <circle cx="11" cy="11" r="7" stroke="#0f8f7f" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M20 20L16 16" stroke="#0f8f7f" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <p className="text-[#044642] text-[14px] mt-2">
            Please select all filter criteria to search for students
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[20px] mt-[28px]">
          {/* Row 1: 4 Action Buttons */}
          <div className="flex flex-wrap items-center gap-[8px]">
            <button
              type="button"
              disabled={filteredStudents.length === 0}
              onClick={handleExportExcel}
              className={`flex-[1_1_46%] sm:flex-none min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                filteredStudents.length === 0
                  ? 'opacity-60 cursor-not-allowed'
                  : 'opacity-100 cursor-pointer hover:opacity-95'
              }`}
              style={{
                background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M14 2v6h6M9 15l6-4M9 11l6 4" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Export</span>
            </button>

            <button
              type="button"
              disabled={profileDisabled}
              onClick={handleDownloadProfiles}
              className={`flex-[1_1_46%] sm:flex-none min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                profileDisabled
                  ? 'opacity-60 cursor-not-allowed'
                  : 'opacity-100 cursor-pointer hover:opacity-95'
              }`}
              style={{
                background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M7 10l5 5 5-5M12 15V3" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>{generatingPdf ? 'Preparing...' : 'Profile'}</span>
            </button>

            <button
              type="button"
              disabled={!canEdit}
              onClick={() => excelInputRef.current?.click()}
              className={`flex-[1_1_46%] sm:flex-none min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                !canEdit
                  ? 'opacity-60 cursor-not-allowed'
                  : 'opacity-100 cursor-pointer hover:opacity-95'
              }`}
              style={{
                background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <path d="M12 5v14M5 12h14" stroke="white" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Add Excel File</span>
            </button>

            <button
              type="button"
              disabled={uploadExcelDisabled}
              onClick={handleUploadExcel}
              className={`flex-[1_1_46%] sm:flex-none min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                uploadExcelDisabled
                  ? 'opacity-60 cursor-not-allowed'
                  : 'opacity-100 cursor-pointer hover:opacity-95'
              }`}
              style={{
                background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <path d="M16 16l-4-4-4 4M12 12v9" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Upload Excel</span>
            </button>
          </div>

          {stagedExcel && (
            <div className="mt-2.5 text-[12px] text-[#075a54] bg-[#e5f8f4] border border-[#bdece3] rounded-[8px] px-3 py-1.5 inline-flex items-center gap-2">
              <span>
                Ready to upload: <strong>{stagedExcel.fileName}</strong> (
                {Object.keys(stagedExcel.updates).length} student(s))
              </span>
              <button
                type="button"
                onClick={() => setStagedExcel(null)}
                className="text-[#044642] hover:text-red-600 cursor-pointer"
                aria-label="Remove staged file"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Row 2: Select Columns to Display (63 checkboxes) */}
          <div className="mt-[16px] bg-white border border-[#b9ddd5] rounded-[12px] p-[12px] sm:p-[16px]">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-[14px]">
              <div className="flex items-center gap-2.5">
                <div className="w-1.5 h-8 sm:h-9 rounded-full bg-[#0f8f7f] shrink-0" />
                <div>
                  <div className="text-[14px] sm:text-[15px] font-bold text-[#03312f] leading-tight">
                    Select Columns to Display
                  </div>
                  <div className="text-[11.5px] sm:text-[12px] text-[#476b69] mt-0.5">
                    Pick the fields you want to see in the table
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSelectAllColumns}
                  className="px-3 py-1.5 rounded-[7px] bg-[#e5f8f4] border border-[#bdece3] text-[#075a54] text-[12px] font-semibold hover:bg-[#d5f3ec] transition-colors cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={handleClearAllColumns}
                  className="px-3 py-1.5 rounded-[7px] bg-[#e1f5f0] border border-[#c5ebe2] text-[#044642] text-[12px] font-semibold hover:bg-[#d3ede6] transition-colors cursor-pointer"
                >
                  Clear All
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-y-[12px]">
              {COLUMNS.map((col) => {
                const isChecked = visibleKeys.includes(col.key);
                return (
                  <div
                    key={col.key}
                    onClick={() => toggleColumn(col.key)}
                    className="w-1/3 md:w-1/4 lg:w-1/5 pr-[6px] flex items-center cursor-pointer select-none"
                  >
                    <CheckBox
                      checked={isChecked}
                      size="sm"
                      ariaLabel={`Toggle ${col.label} column`}
                      onChange={() => toggleColumn(col.key)}
                    />
                    <span className="ml-2 text-[11.5px] sm:text-[12.5px] leading-[15px] font-medium text-[#12343a]">
                      {col.label}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="mt-3 text-[12px] font-medium text-[#476b69]">
              {visibleKeys.length} of {COLUMNS.length} selected
            </div>
          </div>

          {/* Row 3: Toolbar (Update, Clear, Search by keyword) */}
          <div className="mt-[14px] mb-[14px] flex flex-col sm:flex-row sm:items-center justify-end gap-[8px]">
            <button
              type="button"
              disabled={updateDisabled}
              onClick={handleUpdate}
              className={`min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold transition-opacity select-none ${
                updateDisabled
                  ? 'opacity-60 cursor-not-allowed'
                  : 'opacity-100 cursor-pointer hover:opacity-95'
              }`}
              style={{
                background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <path
                  d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M17 21v-8H7v8M7 3v5h8"
                  stroke="white"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>{saving ? 'Updating...' : 'Update'}</span>
            </button>

            <button
              type="button"
              onClick={handleClearAll}
              className="min-h-[43px] px-[14px] py-[7px] rounded-[8px] flex items-center justify-center gap-[8px] text-white text-[12.5px] font-semibold cursor-pointer hover:opacity-95 transition-opacity select-none"
              style={{
                background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                <path d="M18 6L6 18M6 6L18 18" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Clear</span>
            </button>

            <div
              className="w-full sm:w-56 h-[43px] rounded-lg px-[10.5px] border border-[#b9ddd5] bg-white flex items-center focus-within:border-[#5dcbbb] focus-within:ring-2 focus-within:ring-[#5dcbbb]/20 transition-colors"
              style={{
                boxShadow:
                  '0px 1px 2px rgba(18, 18, 23, 0.05), 0px 1px 2px rgba(18, 18, 23, 0.03)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="mr-2 shrink-0">
                <circle cx="11" cy="11" r="7" stroke="#0f8f7f" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M20 20L16 16" stroke="#0f8f7f" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <input
                type="text"
                value={keyword}
                onChange={(e) => {
                  setKeyword(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by keyword"
                className="w-full bg-transparent text-sm text-[#12343a] placeholder:text-[#64748b] outline-none"
              />
            </div>
          </div>

          {/* Total records count */}
          <div className="text-[13px] text-[#12343a] mb-[8px]">
            Total records: {totalCount}
          </div>

          {/* Row 4: Data Table Card (Checkbox, SL, dynamic columns — NO fixed Profile Photo column) */}
          <div className="bg-white border border-[#98d9cc]/90 rounded-[16px] overflow-hidden shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
            <div className="overflow-x-auto">
              <div className="min-w-full w-max">
                {/* Header */}
                <div
                  className="flex items-center"
                  style={{
                    background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)',
                  }}
                >
                  <div className="w-[56px] min-w-[56px] shrink-0 px-[16px] py-[12px] border-r border-white/10 flex items-center justify-center">
                    <CheckBox
                      checked={allPageSelected}
                      onDark
                      ariaLabel="Select all students on current page"
                      onChange={toggleSelectAllPage}
                    />
                  </div>
                  <div className="w-[76px] min-w-[76px] shrink-0 px-[12px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                    SL
                  </div>
                  {visibleColumns.map((col, colIdx) => {
                    const isLast = colIdx === visibleColumns.length - 1;
                    return (
                      <div
                        key={col.key}
                        className={`${col.minWidthClass} ${
                          col.flexGrow ? 'flex-1' : 'shrink-0'
                        } px-[16px] py-[12px] ${
                          isLast ? '' : 'border-r border-white/10'
                        } text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8]`}
                      >
                        {col.label}
                      </div>
                    );
                  })}
                </div>

                {/* Body */}
                {pageStudents.length === 0 ? (
                  <div className="py-12 px-4 text-center text-sm text-[#044642] bg-white">
                    No students found for the selected criteria.
                  </div>
                ) : (
                  pageStudents.map((s, idx) => {
                    const isSelected = selectedIds.has(s.id);
                    const rowBg = isSelected
                      ? 'bg-[#d8f3ec]'
                      : idx % 2 === 1
                      ? 'bg-[#e1f5f0]/60'
                      : 'bg-white';

                    return (
                      <div
                        key={s.id}
                        onClick={() => toggleSelectRow(s.id)}
                        className={`flex items-stretch border-b border-[#c5ebe2] hover:bg-[#e5f8f4]/40 transition-colors cursor-pointer ${rowBg}`}
                      >
                        <div className="w-[56px] min-w-[56px] shrink-0 px-[16px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-center">
                          <CheckBox
                            checked={isSelected}
                            ariaLabel={`Select ${s.name}`}
                            onChange={() => toggleSelectRow(s.id)}
                          />
                        </div>
                        <div className="w-[76px] min-w-[76px] shrink-0 px-[12px] py-[12px] border-r border-[#c5ebe2] flex items-center justify-center text-sm text-[#044642]">
                          {pageStartIdx + idx + 1}
                        </div>

                        {visibleColumns.map((col, colIdx) => {
                          const isLast = colIdx === visibleColumns.length - 1;
                          const val = getCellValue(s, col.key);
                          const isModified =
                            drafts[s.id] !== undefined &&
                            Object.prototype.hasOwnProperty.call(drafts[s.id], col.key) &&
                            drafts[s.id][col.key] !== getRawFieldValue(s, col.key);

                          if (col.kind === 'photo') {
                            return (
                              <div
                                key={col.key}
                                className={`${col.minWidthClass} shrink-0 px-[12px] py-[10px] ${
                                  isLast ? '' : 'border-r border-[#c5ebe2]'
                                } flex items-center gap-2`}
                              >
                                {val ? (
                                  <img
                                    src={val}
                                    alt={col.label}
                                    draggable={false}
                                    className="w-[46px] h-[52px] object-cover rounded-[6px] border border-[#b9ddd5] bg-white shrink-0"
                                  />
                                ) : (
                                  <SmallPhotoPlaceholder />
                                )}
                                {isSelected && canEdit && (
                                  <div className="flex flex-col gap-1">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        triggerPhotoUpload(s.id, col.key);
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0f8f7f] text-white text-[10.5px] font-semibold hover:bg-[#075a54] cursor-pointer"
                                    >
                                      <ImagePlus className="w-3 h-3" />
                                      <span>{val ? 'Change' : 'Add'}</span>
                                    </button>
                                    {val && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setDraftValue(s, col.key, '');
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-50 text-red-700 border border-red-200 text-[10.5px] font-semibold hover:bg-red-100 cursor-pointer"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                        <span>Clear</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          const isInvalidPhone =
                            col.kind === 'phone' && val !== '' && !isValidPhone11(val);
                          const isInvalidCode =
                            col.kind === 'studentCode' && !isValidSixDigitStudentCode(val);
                          const hasErr = isInvalidPhone || isInvalidCode;

                          return (
                            <div
                              key={col.key}
                              className={`${col.minWidthClass} ${
                                col.flexGrow ? 'flex-1' : 'shrink-0'
                              } px-[16px] py-[10px] ${
                                isLast ? '' : 'border-r border-[#c5ebe2]'
                              } flex items-center text-sm text-[#044642] break-words`}
                            >
                              {isSelected && canEdit ? (
                                col.kind === 'select' && col.options ? (
                                  <select
                                    value={val}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => setDraftValue(s, col.key, e.target.value)}
                                    className={`w-full h-[36px] px-2 rounded-[6px] border text-[13px] bg-white outline-none focus:ring-2 focus:ring-[#5dcbbb]/30 ${
                                      isModified
                                        ? 'border-[#0f8f7f] text-[#03312f] font-semibold'
                                        : 'border-[#5dcbbb] text-[#044642]'
                                    }`}
                                  >
                                    <option value="">Select</option>
                                    {col.options.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    type={
                                      col.kind === 'date'
                                        ? 'date'
                                        : col.kind === 'email'
                                        ? 'email'
                                        : 'text'
                                    }
                                    inputMode={
                                      col.kind === 'phone' ||
                                      col.kind === 'nid' ||
                                      col.kind === 'digits' ||
                                      col.kind === 'studentCode'
                                        ? 'numeric'
                                        : undefined
                                    }
                                    maxLength={col.maxLength}
                                    value={val}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => setDraftValue(s, col.key, e.target.value)}
                                    placeholder={col.label}
                                    className={`w-full h-[36px] px-2.5 rounded-[6px] border text-[13px] bg-white outline-none focus:ring-2 focus:ring-[#5dcbbb]/30 ${
                                      col.kind === 'phone' ||
                                      col.kind === 'nid' ||
                                      col.kind === 'digits' ||
                                      col.kind === 'studentCode'
                                        ? 'tabular-nums'
                                        : ''
                                    } ${
                                      hasErr
                                        ? 'border-red-400 text-red-700'
                                        : isModified
                                        ? 'border-[#0f8f7f] text-[#03312f] font-semibold'
                                        : 'border-[#5dcbbb] text-[#044642]'
                                    }`}
                                  />
                                )
                              ) : (
                                <span
                                  className={`${isModified ? 'font-semibold text-[#0f8f7f]' : ''} ${
                                    col.kind === 'phone' ||
                                    col.kind === 'nid' ||
                                    col.kind === 'studentCode'
                                      ? 'tabular-nums'
                                      : ''
                                  }`}
                                >
                                  {val || '—'}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Pagination Footer */}
            <div className="bg-[#eef8f5] border-t border-[#98d9cc] px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#476b69]">Rows</span>
                  <div className="w-[120px]">
                    <TealSelect
                      value={String(rowsPerPage)}
                      placeholder="Rows"
                      options={ROWS_OPTIONS}
                      clearable={false}
                      openUpward
                      onChange={(val) => {
                        const n = Number(val) || 25;
                        setRowsPerPage(n);
                        setPage(1);
                      }}
                    />
                  </div>
                </div>
                <div className="text-xs font-semibold text-[#476b69]">
                  {rangeStart}-{rangeEnd} of {totalCount}
                </div>
              </div>

              <div className="flex items-center justify-center">
                <div className="flex items-center gap-[6px]">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage(1)}
                    aria-label="First page"
                    className={`h-9 w-9 flex items-center justify-center rounded-xl border border-[#b9ddd5] bg-white text-[#0f8f7f] text-[15px] transition-opacity ${
                      page <= 1
                        ? 'opacity-30 cursor-not-allowed'
                        : 'cursor-pointer hover:bg-[#e5f8f4]'
                    }`}
                  >
                    &laquo;
                  </button>
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous page"
                    className={`h-9 w-9 flex items-center justify-center rounded-xl border border-[#b9ddd5] bg-white text-[#0f8f7f] text-[15px] transition-opacity ${
                      page <= 1
                        ? 'opacity-30 cursor-not-allowed'
                        : 'cursor-pointer hover:bg-[#e5f8f4]'
                    }`}
                  >
                    &lsaquo;
                  </button>

                  {visiblePageNumbers.map((pNum) => {
                    const isActive = pNum === page;
                    return (
                      <button
                        key={pNum}
                        type="button"
                        onClick={() => setPage(pNum)}
                        className={`h-9 min-w-[36px] px-2 flex items-center justify-center rounded-xl text-[13px] transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#0f8f7f] text-white font-bold border border-[#0f8f7f] shadow-[0_3px_6px_rgba(15,143,127,0.3)]'
                            : 'bg-white border border-[#b9ddd5] text-[#044642] font-semibold hover:bg-[#e5f8f4]'
                        }`}
                      >
                        {pNum}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    aria-label="Next page"
                    className={`h-9 w-9 flex items-center justify-center rounded-xl border border-[#b9ddd5] bg-white text-[#0f8f7f] text-[15px] transition-opacity ${
                      page >= totalPages
                        ? 'opacity-30 cursor-not-allowed'
                        : 'cursor-pointer hover:bg-[#e5f8f4]'
                    }`}
                  >
                    &rsaquo;
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage(totalPages)}
                    aria-label="Last page"
                    className={`h-9 w-9 flex items-center justify-center rounded-xl border border-[#b9ddd5] bg-white text-[#0f8f7f] text-[15px] transition-opacity ${
                      page >= totalPages
                        ? 'opacity-30 cursor-not-allowed'
                        : 'cursor-pointer hover:bg-[#e5f8f4]'
                    }`}
                  >
                    &raquo;
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
