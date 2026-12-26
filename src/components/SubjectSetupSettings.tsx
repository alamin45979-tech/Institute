import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Eraser,
  Plus,
  Save,
  Search,
  Trash2,
  UserCheck,
  UserMinus,
  X,
} from 'lucide-react';
import { STANDARD_BOARD_SUBJECTS } from '../lib/defaults';
import { useLanguage } from '../lib/i18n';
import { saveAcademicConfig } from '../services/portalService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  PendingNewSubjectItem,
  StudentFourthSubjectAssignment,
  StudentIrregularSubjectAssignment,
  StudentRecord,
  SubjectConfigurationRow,
  SubjectItem,
  SubjectsPayload,
} from '../types/portal';

export type SubjectSetupMode =
  | 'ms-subjects'
  | 'ms-subject-configure'
  | 'ms-fourth-subject-assign'
  | 'ms-irregular-assign'
  | 'ms-irregular-update';

interface SubjectSetupSettingsProps {
  mode: SubjectSetupMode;
  instituteId: string;
  currentUid: string;
  canEdit?: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload;
  subjectsConfig: SubjectsPayload;
  students: StudentRecord[];
  onSubjectsUpdated: (next: SubjectsPayload) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

interface MappingComboOption {
  key: string;
  label: string;
  className: string;
  shift: string;
  section: string;
  groups: string[];
}

export const SubjectSetupSettings: React.FC<SubjectSetupSettingsProps> = ({
  mode,
  instituteId,
  currentUid,
  canEdit = true,
  masterConfig,
  mappingsConfig,
  subjectsConfig,
  students,
  onSubjectsUpdated,
  onToast,
}) => {
  const { tx } = useLanguage();
  const [saving, setSaving] = useState(false);

  // =========================================================================
  // Screen 4.1: Subjects (ms-subjects)
  // =========================================================================
  const [catalogDropdownOpen, setCatalogDropdownOpen] = useState(false);
  const [selectedCatalogCodes, setSelectedCatalogCodes] = useState<string[]>([]);
  const catalogDropdownRef = useRef<HTMLDivElement | null>(null);

  const [reqSubjectName, setReqSubjectName] = useState('');
  const [reqSubjectCode, setReqSubjectCode] = useState('');

  const [subjectSearch, setSubjectSearch] = useState('');
  const [checkedSubjectIds, setCheckedSubjectIds] = useState<string[]>([]);
  const [shortNameDrafts, setShortNameDrafts] = useState<Record<string, string>>({});
  const [rowsPerPage, setRowsPerPage] = useState<number>(50);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [confirmDeleteSubject, setConfirmDeleteSubject] = useState<SubjectItem | null>(null);

  useEffect(() => {
    const drafts: Record<string, string> = {};
    for (const item of subjectsConfig.items) {
      drafts[item.id] = item.shortName || '';
    }
    setShortNameDrafts(drafts);
  }, [subjectsConfig.items]);

  useEffect(() => {
    const onDocMouseDown = (event: MouseEvent) => {
      if (
        catalogDropdownRef.current &&
        !catalogDropdownRef.current.contains(event.target as Node)
      ) {
        setCatalogDropdownOpen(false);
      }
      if (
        configDropdownRef.current &&
        !configDropdownRef.current.contains(event.target as Node)
      ) {
        setConfigDropdownOpen(false);
      }
      if (
        irregDropdownRef.current &&
        !irregDropdownRef.current.contains(event.target as Node)
      ) {
        setIrregDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  const persistSubjectsPayload = async (next: SubjectsPayload, msg?: string) => {
    setSaving(true);
    try {
      await saveAcademicConfig(instituteId, 'subjects', currentUid, next);
      onSubjectsUpdated(next);
      if (msg) onToast('success', msg);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error
          ? err.message
          : tx('Failed to update subject settings.', 'বিষয় সেটআপ সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  // Screen 4.1 Handlers
  const toggleCatalogCode = (code: string) => {
    setSelectedCatalogCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleEnlistSelected = async () => {
    if (!canEdit || selectedCatalogCodes.length === 0) return;
    const defaultDept = masterConfig.departments[0] || 'School';
    const existingKeys = new Set(
      subjectsConfig.items.map((s) => `${s.code.trim().toLowerCase()}::${s.name.trim().toLowerCase()}`)
    );

    const newItems: SubjectItem[] = [];
    selectedCatalogCodes.forEach((code, idx) => {
      const cat = STANDARD_BOARD_SUBJECTS.find((b) => b.code === code);
      if (!cat) return;
      const key = `${cat.code.toLowerCase()}::${cat.name.toLowerCase()}`;
      if (existingKeys.has(key)) return;
      existingKeys.add(key);
      newItems.push({
        id: `sub_${Date.now()}_${idx}`,
        code: cat.code,
        name: cat.name,
        shortName: cat.shortName,
        department: defaultDept,
        subjectType: cat.subjectType,
        fullMarks: 100,
        passMarks: 33,
        active: true,
      });
    });

    if (newItems.length === 0) {
      onToast(
        'error',
        tx('Selected subject(s) are already in Current Subjects.', 'নির্বাচিত বিষয়গুলো ইতোমধ্যেই তালিকায় রয়েছে।')
      );
      return;
    }

    const updated: SubjectsPayload = {
      ...subjectsConfig,
      items: [...subjectsConfig.items, ...newItems],
    };
    setSelectedCatalogCodes([]);
    setCatalogDropdownOpen(false);
    await persistSubjectsPayload(
      updated,
      tx(
        `Enlisted ${newItems.length} subject(s) to Current Subjects.`,
        `${newItems.length}টি বিষয় তালিকায় যুক্ত হয়েছে।`
      )
    );
  };

  const handleRequestNewSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const name = reqSubjectName.trim();
    const code = reqSubjectCode.trim();
    if (!name || !code) {
      onToast(
        'error',
        tx('Enter both Subject Name and Subject Code.', 'বিষয়ের নাম এবং কোড উভয়ই লিখুন।')
      );
      return;
    }
    const existingPending = subjectsConfig.pendingNewSubjects || [];
    const dup = existingPending.some(
      (p) => p.code.toLowerCase() === code.toLowerCase() && p.name.toLowerCase() === name.toLowerCase()
    );
    if (dup) {
      onToast('error', tx('Already in New Subject list.', 'এই বিষয়টি ইতোমধ্যেই নতুন তালিকায় রয়েছে।'));
      return;
    }

    const nextPending: PendingNewSubjectItem[] = [
      ...existingPending,
      { id: `req_${Date.now()}`, code, name },
    ];
    const updated: SubjectsPayload = {
      ...subjectsConfig,
      pendingNewSubjects: nextPending,
    };
    setReqSubjectName('');
    setReqSubjectCode('');
    await persistSubjectsPayload(
      updated,
      tx('Added to New Subject list.', 'নতুন বিষয় তালিকায় যোগ করা হয়েছে।')
    );
  };

  const handleSaveNewSubjectsList = async () => {
    if (!canEdit) return;
    const pending = subjectsConfig.pendingNewSubjects || [];
    if (pending.length === 0) return;

    const defaultDept = masterConfig.departments[0] || 'School';
    const existingKeys = new Set(
      subjectsConfig.items.map((s) => `${s.code.trim().toLowerCase()}::${s.name.trim().toLowerCase()}`)
    );
    const additions: SubjectItem[] = [];
    pending.forEach((p, idx) => {
      const k = `${p.code.trim().toLowerCase()}::${p.name.trim().toLowerCase()}`;
      if (existingKeys.has(k)) return;
      existingKeys.add(k);
      additions.push({
        id: `sub_${Date.now()}_${idx}`,
        code: p.code.trim(),
        name: p.name.trim(),
        shortName: '',
        department: defaultDept,
        subjectType: 'Compulsory',
        fullMarks: 100,
        passMarks: 33,
        active: true,
      });
    });

    const updated: SubjectsPayload = {
      ...subjectsConfig,
      items: [...subjectsConfig.items, ...additions],
      pendingNewSubjects: [],
    };
    await persistSubjectsPayload(
      updated,
      tx(
        `Saved ${additions.length} new subject(s) to Current Subjects.`,
        `${additions.length}টি নতুন বিষয় মূল তালিকায় সংরক্ষিত হয়েছে।`
      )
    );
  };

  const handleClearNewSubjectsList = async () => {
    if (!canEdit) return;
    const updated: SubjectsPayload = {
      ...subjectsConfig,
      pendingNewSubjects: [],
    };
    await persistSubjectsPayload(
      updated,
      tx('Cleared New Subject staging list.', 'নতুন বিষয় তালিকা পরিষ্কার করা হয়েছে।')
    );
  };

  const handleRemovePendingItem = async (id: string) => {
    if (!canEdit) return;
    const updated: SubjectsPayload = {
      ...subjectsConfig,
      pendingNewSubjects: (subjectsConfig.pendingNewSubjects || []).filter((p) => p.id !== id),
    };
    await persistSubjectsPayload(updated);
  };

  const handleUpdateShortNames = async () => {
    if (!canEdit) return;
    const nextItems = subjectsConfig.items.map((item) => ({
      ...item,
      shortName: (shortNameDrafts[item.id] ?? item.shortName ?? '').trim(),
    }));
    const updated: SubjectsPayload = {
      ...subjectsConfig,
      items: nextItems,
    };
    setCheckedSubjectIds([]);
    await persistSubjectsPayload(
      updated,
      tx('Subject short names updated.', 'বিষয়ের সংক্ষিপ্ত নাম আপডেট হয়েছে।')
    );
  };

  const handleDeleteCurrentSubject = async () => {
    if (!canEdit || !confirmDeleteSubject) return;
    const delId = confirmDeleteSubject.id;
    const updated: SubjectsPayload = {
      ...subjectsConfig,
      items: subjectsConfig.items.filter((s) => s.id !== delId),
    };
    setConfirmDeleteSubject(null);
    setCheckedSubjectIds((prev) => prev.filter((id) => id !== delId));
    await persistSubjectsPayload(
      updated,
      tx('Subject removed from Current Subjects.', 'বিষয়টি তালিকা থেকে মুছে ফেলা হয়েছে।')
    );
  };

  const filteredCurrentSubjects = useMemo(() => {
    const q = subjectSearch.trim().toLowerCase();
    if (!q) return subjectsConfig.items;
    return subjectsConfig.items.filter(
      (s) =>
        s.code.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        (s.shortName || '').toLowerCase().includes(q)
    );
  }, [subjectsConfig.items, subjectSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredCurrentSubjects.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedSubjects = useMemo(() => {
    const start = (safePage - 1) * rowsPerPage;
    return filteredCurrentSubjects.slice(start, start + rowsPerPage);
  }, [filteredCurrentSubjects, safePage, rowsPerPage]);

  // =========================================================================
  // Screen 4.2: Configure (ms-subject-configure)
  // =========================================================================
  const [cfgYear, setCfgYear] = useState<string>(
    masterConfig.activeYear || masterConfig.academicYears[0] || '2026'
  );
  const [cfgDept, setCfgDept] = useState<string>(masterConfig.departments[0] || 'School');
  const [cfgClass, setCfgClass] = useState<string>(masterConfig.classes[0] || 'Six');
  const [searchedCfgFilter, setSearchedCfgFilter] = useState<{
    year: string;
    department: string;
    className: string;
  } | null>(null);

  const cfgClassOptions = useMemo(() => {
    const mapped = mappingsConfig.rows
      .filter((r) => r.active && r.department === cfgDept)
      .map((r) => r.className);
    const unique = Array.from(new Set(mapped));
    return unique.length > 0 ? unique : masterConfig.classes;
  }, [mappingsConfig.rows, cfgDept, masterConfig.classes]);

  useEffect(() => {
    if (cfgClassOptions.length > 0 && !cfgClassOptions.includes(cfgClass)) {
      setCfgClass(cfgClassOptions[0]);
    }
  }, [cfgClassOptions, cfgClass]);

  const [configDropdownOpen, setConfigDropdownOpen] = useState(false);
  const configDropdownRef = useRef<HTMLDivElement | null>(null);
  const [selectedConfigAddIds, setSelectedConfigAddIds] = useState<string[]>([]);
  const [cfgKeywordSearch, setCfgKeywordSearch] = useState('');
  const [cfgDraftRows, setCfgDraftRows] = useState<SubjectConfigurationRow[]>([]);

  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copyTargetYear, setCopyTargetYear] = useState<string>(
    masterConfig.activeYear || masterConfig.academicYears[0] || '2026'
  );
  const [copyTargetDept, setCopyTargetDept] = useState<string>(
    masterConfig.departments[0] || 'School'
  );
  const [copyTargetClass, setCopyTargetClass] = useState<string>(
    masterConfig.classes[0] || 'Six'
  );

  const allConfigs = subjectsConfig.configurations || [];

  const activeConfiguredRows = useMemo(() => {
    if (!searchedCfgFilter) return [];
    return allConfigs
      .filter(
        (c) =>
          c.academicYear === searchedCfgFilter.year &&
          c.department === searchedCfgFilter.department &&
          c.className === searchedCfgFilter.className
      )
      .sort((a, b) => a.serial - b.serial);
  }, [allConfigs, searchedCfgFilter]);

  useEffect(() => {
    setCfgDraftRows(activeConfiguredRows);
  }, [activeConfiguredRows]);

  const filteredConfiguredRows = useMemo(() => {
    const q = cfgKeywordSearch.trim().toLowerCase();
    if (!q) return cfgDraftRows;
    return cfgDraftRows.filter(
      (r) =>
        r.subjectCode.toLowerCase().includes(q) ||
        r.subjectName.toLowerCase().includes(q) ||
        r.subjectType.toLowerCase().includes(q)
    );
  }, [cfgDraftRows, cfgKeywordSearch]);

  const availableSubjectsForConfig = useMemo(() => {
    const usedIds = new Set(activeConfiguredRows.map((c) => c.subjectId));
    return subjectsConfig.items.filter((s) => s.active && !usedIds.has(s.id));
  }, [subjectsConfig.items, activeConfiguredRows]);

  const handleCfgSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchedCfgFilter({ year: cfgYear, department: cfgDept, className: cfgClass });
    setSelectedConfigAddIds([]);
    setCfgKeywordSearch('');
  };

  const handleAddSelectedToConfig = async () => {
    if (!canEdit || !searchedCfgFilter || selectedConfigAddIds.length === 0) return;
    const baseSerial = activeConfiguredRows.reduce((m, r) => Math.max(m, r.serial), 0);
    const additions: SubjectConfigurationRow[] = [];
    selectedConfigAddIds.forEach((subId, idx) => {
      const sub = subjectsConfig.items.find((s) => s.id === subId);
      if (!sub) return;
      additions.push({
        id: `cfg_${Date.now()}_${idx}`,
        academicYear: searchedCfgFilter.year,
        department: searchedCfgFilter.department,
        className: searchedCfgFilter.className,
        subjectId: sub.id,
        subjectCode: sub.code,
        subjectName: sub.name,
        subjectType: sub.subjectType,
        fullMarks: sub.fullMarks,
        passMarks: sub.passMarks,
        serial: baseSerial + idx + 1,
        active: true,
      });
    });

    const updated: SubjectsPayload = {
      ...subjectsConfig,
      configurations: [...allConfigs, ...additions],
    };
    setSelectedConfigAddIds([]);
    setConfigDropdownOpen(false);
    await persistSubjectsPayload(
      updated,
      tx(
        `Added ${additions.length} subject(s) to configuration.`,
        `${additions.length}টি বিষয় কনফিগারেশনে যুক্ত হয়েছে।`
      )
    );
  };

  const handleApplyConfigEdits = async () => {
    if (!canEdit || !searchedCfgFilter) return;
    const others = allConfigs.filter(
      (c) =>
        !(
          c.academicYear === searchedCfgFilter.year &&
          c.department === searchedCfgFilter.department &&
          c.className === searchedCfgFilter.className
        )
    );
    const updated: SubjectsPayload = {
      ...subjectsConfig,
      configurations: [...others, ...cfgDraftRows.sort((a, b) => a.serial - b.serial)],
    };
    await persistSubjectsPayload(
      updated,
      tx('Subject configuration updated.', 'বিষয় কনফিগারেশন সংরক্ষিত হয়েছে।')
    );
  };

  const handleRemoveConfiguredSubject = async (cfgId: string) => {
    if (!canEdit) return;
    const updated: SubjectsPayload = {
      ...subjectsConfig,
      configurations: allConfigs.filter((c) => c.id !== cfgId),
    };
    await persistSubjectsPayload(
      updated,
      tx('Subject removed from configuration.', 'কনফিগারেশন থেকে বিষয়টি সরানো হয়েছে।')
    );
  };

  const handleCopyConfiguration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !searchedCfgFilter || activeConfiguredRows.length === 0) return;
    if (
      copyTargetYear === searchedCfgFilter.year &&
      copyTargetDept === searchedCfgFilter.department &&
      copyTargetClass === searchedCfgFilter.className
    ) {
      onToast(
        'error',
        tx('Select a different target class to copy to.', 'কপি করার জন্য ভিন্ন একটি শ্রেণি নির্বাচন করুন।')
      );
      return;
    }

    const withoutTarget = allConfigs.filter(
      (c) =>
        !(
          c.academicYear === copyTargetYear &&
          c.department === copyTargetDept &&
          c.className === copyTargetClass
        )
    );
    const cloned = activeConfiguredRows.map((row, idx) => ({
      ...row,
      id: `cfg_${Date.now()}_${idx}`,
      academicYear: copyTargetYear,
      department: copyTargetDept,
      className: copyTargetClass,
    }));

    const updated: SubjectsPayload = {
      ...subjectsConfig,
      configurations: [...withoutTarget, ...cloned],
    };
    setCopyModalOpen(false);
    await persistSubjectsPayload(
      updated,
      tx(
        `Copied ${cloned.length} subject(s) to ${copyTargetDept} · ${copyTargetClass} (${copyTargetYear}).`,
        `${copyTargetDept} · ${copyTargetClass} (${copyTargetYear})-এ ${cloned.length}টি বিষয় কপি হয়েছে।`
      )
    );
  };

  const configurationSummaryGroups = useMemo(() => {
    const map = new Map<
      string,
      { year: string; department: string; className: string; count: number; fourthCount: number }
    >();
    for (const c of allConfigs) {
      const k = `${c.academicYear}::${c.department}::${c.className}`;
      const prev = map.get(k) || {
        year: c.academicYear,
        department: c.department,
        className: c.className,
        count: 0,
        fourthCount: 0,
      };
      prev.count += 1;
      if (c.subjectType === 'Optional (4th)') prev.fourthCount += 1;
      map.set(k, prev);
    }
    return Array.from(map.values());
  }, [allConfigs]);

  // =========================================================================
  // Shared Filter State for Screens 4.3, 4.4, 4.5
  // =========================================================================
  const [stuFilterYear, setStuFilterYear] = useState<string>(
    masterConfig.activeYear || masterConfig.academicYears[0] || '2026'
  );
  const [stuFilterDept, setStuFilterDept] = useState<string>(
    masterConfig.departments[0] || 'School'
  );

  const mappingCombos = useMemo<MappingComboOption[]>(() => {
    const list: MappingComboOption[] = [];
    const seen = new Set<string>();
    for (const row of mappingsConfig.rows) {
      if (!row.active || row.department !== stuFilterDept) continue;
      for (const sec of row.sections) {
        const key = `${row.className}::${row.shift}::${sec}`;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({
          key,
          label: `${row.className} - ${row.shift} - ${sec}`,
          className: row.className,
          shift: row.shift,
          section: sec,
          groups: row.groups,
        });
      }
    }
    return list;
  }, [mappingsConfig.rows, stuFilterDept]);

  const [stuComboKey, setStuComboKey] = useState<string>('');
  const [stuGroup, setStuGroup] = useState<string>(masterConfig.groups[0] || 'Common');

  useEffect(() => {
    if (mappingCombos.length > 0 && !mappingCombos.some((c) => c.key === stuComboKey)) {
      setStuComboKey(mappingCombos[0].key);
      if (mappingCombos[0].groups.length > 0) {
        setStuGroup(mappingCombos[0].groups[0]);
      }
    } else if (mappingCombos.length === 0) {
      setStuComboKey('');
    }
  }, [mappingCombos, stuComboKey]);

  const activeComboObj = useMemo(
    () => mappingCombos.find((c) => c.key === stuComboKey) || null,
    [mappingCombos, stuComboKey]
  );

  const availableGroupsForCombo = useMemo(() => {
    if (activeComboObj && activeComboObj.groups.length > 0) {
      return activeComboObj.groups;
    }
    return masterConfig.groups;
  }, [activeComboObj, masterConfig.groups]);

  useEffect(() => {
    if (
      availableGroupsForCombo.length > 0 &&
      !availableGroupsForCombo.includes(stuGroup)
    ) {
      setStuGroup(availableGroupsForCombo[0]);
    }
  }, [availableGroupsForCombo, stuGroup]);

  const [searchedStuFilter, setSearchedStuFilter] = useState<{
    year: string;
    department: string;
    className: string;
    shift: string;
    section: string;
    group: string;
  } | null>(null);

  // Reset searched table when switching between 4th subject / irregular modes
  useEffect(() => {
    setSearchedStuFilter(null);
    setCheckedStudentIds([]);
    setSelectedFourthSubjectId('');
    setSelectedIrregSubjectIds([]);
  }, [mode]);

  const matchingStudents = useMemo(() => {
    if (!searchedStuFilter) return [];
    return students
      .filter(
        (s) =>
          s.status === 'active' &&
          s.academicYear === searchedStuFilter.year &&
          s.department === searchedStuFilter.department &&
          s.className === searchedStuFilter.className &&
          s.shift === searchedStuFilter.shift &&
          s.section === searchedStuFilter.section &&
          (!searchedStuFilter.group || s.group === searchedStuFilter.group)
      )
      .sort((a, b) => Number(a.roll) - Number(b.roll));
  }, [students, searchedStuFilter]);

  const [checkedStudentIds, setCheckedStudentIds] = useState<string[]>([]);
  const [selectedFourthSubjectId, setSelectedFourthSubjectId] = useState<string>('');
  const [selectedIrregSubjectIds, setSelectedIrregSubjectIds] = useState<string[]>([]);
  const [irregDropdownOpen, setIrregDropdownOpen] = useState(false);
  const irregDropdownRef = useRef<HTMLDivElement | null>(null);

  const handleStudentFilterSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeComboObj) {
      onToast(
        'error',
        tx(
          'No Class-Shift-Section mapping found for this Department.',
          'এই ডিপার্টমেন্টের জন্য কোনো শ্রেণি-শিফট-শাখা ম্যাপিং পাওয়া যায়নি।'
        )
      );
      return;
    }
    setSearchedStuFilter({
      year: stuFilterYear,
      department: stuFilterDept,
      className: activeComboObj.className,
      shift: activeComboObj.shift,
      section: activeComboObj.section,
      group: stuGroup,
    });
    setCheckedStudentIds([]);
  };

  // Candidate 4th subjects (prioritize Optional (4th) from configured rows, then all institute items)
  const candidateFourthSubjects = useMemo(() => {
    if (searchedStuFilter) {
      const cfg = allConfigs.filter(
        (c) =>
          c.academicYear === searchedStuFilter.year &&
          c.department === searchedStuFilter.department &&
          c.className === searchedStuFilter.className &&
          c.active
      );
      const optCfg = cfg.filter((c) => c.subjectType === 'Optional (4th)');
      if (optCfg.length > 0) {
        return optCfg.map((c) => ({
          id: c.subjectId,
          code: c.subjectCode,
          name: c.subjectName,
        }));
      }
      if (cfg.length > 0) {
        return cfg.map((c) => ({
          id: c.subjectId,
          code: c.subjectCode,
          name: c.subjectName,
        }));
      }
    }
    const optItems = subjectsConfig.items.filter(
      (s) => s.active && s.subjectType === 'Optional (4th)'
    );
    const base = optItems.length > 0 ? optItems : subjectsConfig.items.filter((s) => s.active);
    return base.map((s) => ({ id: s.id, code: s.code, name: s.name }));
  }, [searchedStuFilter, allConfigs, subjectsConfig.items]);

  const candidateIrregularSubjects = useMemo(() => {
    if (searchedStuFilter) {
      const cfg = allConfigs.filter(
        (c) =>
          c.academicYear === searchedStuFilter.year &&
          c.department === searchedStuFilter.department &&
          c.className === searchedStuFilter.className &&
          c.active
      );
      if (cfg.length > 0) {
        return cfg.map((c) => ({
          id: c.subjectId,
          code: c.subjectCode,
          name: c.subjectName,
        }));
      }
    }
    return subjectsConfig.items
      .filter((s) => s.active)
      .map((s) => ({ id: s.id, code: s.code, name: s.name }));
  }, [searchedStuFilter, allConfigs, subjectsConfig.items]);

  // 4th Subject Assignments lookup & handlers
  const fourthAssignments = subjectsConfig.fourthSubjectAssignments || [];
  const filteredFourthAssignments = useMemo(() => {
    if (!searchedStuFilter) return [];
    return fourthAssignments.filter(
      (a) =>
        a.academicYear === searchedStuFilter.year &&
        a.department === searchedStuFilter.department &&
        a.className === searchedStuFilter.className &&
        a.shift === searchedStuFilter.shift &&
        a.section === searchedStuFilter.section &&
        a.group === searchedStuFilter.group
    );
  }, [fourthAssignments, searchedStuFilter]);

  const fourthAssignmentByStudent = useMemo(() => {
    const map = new Map<string, StudentFourthSubjectAssignment>();
    for (const a of filteredFourthAssignments) {
      map.set(a.studentId, a);
    }
    return map;
  }, [filteredFourthAssignments]);

  const handleAssignFourthSubject = async () => {
    if (!canEdit || !searchedStuFilter) return;
    if (checkedStudentIds.length === 0) {
      onToast('error', tx('Select at least one student.', 'কমপক্ষে একজন শিক্ষার্থী নির্বাচন করুন।'));
      return;
    }
    const chosenSub = candidateFourthSubjects.find((s) => s.id === selectedFourthSubjectId);
    if (!chosenSub) {
      onToast('error', tx('Select a 4th subject first.', 'একটি ৪র্থ বিষয় নির্বাচন করুন।'));
      return;
    }

    const selectedSet = new Set(checkedStudentIds);
    const remaining = fourthAssignments.filter((a) => !selectedSet.has(a.studentId));
    const additions: StudentFourthSubjectAssignment[] = matchingStudents
      .filter((s) => selectedSet.has(s.id))
      .map((s) => ({
        id: `4th_${s.id}`,
        academicYear: searchedStuFilter.year,
        department: searchedStuFilter.department,
        className: searchedStuFilter.className,
        shift: searchedStuFilter.shift,
        section: searchedStuFilter.section,
        group: searchedStuFilter.group,
        studentId: s.id,
        studentCode: s.studentCode,
        roll: s.roll,
        studentName: s.name,
        subjectId: chosenSub.id,
        subjectCode: chosenSub.code,
        subjectName: chosenSub.name,
      }));

    const updated: SubjectsPayload = {
      ...subjectsConfig,
      fourthSubjectAssignments: [...remaining, ...additions],
    };
    setCheckedStudentIds([]);
    await persistSubjectsPayload(
      updated,
      tx(
        `Assigned ${chosenSub.name} to ${additions.length} student(s).`,
        `${additions.length} জন শিক্ষার্থীর জন্য ${chosenSub.name} (৪র্থ বিষয়) নির্ধারণ করা হয়েছে।`
      )
    );
  };

  const handleUnassignFourthSubject = async (idsToClear?: string[]) => {
    if (!canEdit) return;
    const targets = idsToClear || checkedStudentIds;
    if (targets.length === 0) return;
    const targetSet = new Set(targets);
    const updated: SubjectsPayload = {
      ...subjectsConfig,
      fourthSubjectAssignments: fourthAssignments.filter((a) => !targetSet.has(a.studentId)),
    };
    setCheckedStudentIds([]);
    await persistSubjectsPayload(
      updated,
      tx(
        `Unassigned 4th subject for ${targets.length} student(s).`,
        `${targets.length} জন শিক্ষার্থীর ৪র্থ বিষয় বাতিল করা হয়েছে।`
      )
    );
  };

  // Irregular Assignments lookup & handlers
  const irregularAssignments = subjectsConfig.irregularAssignments || [];
  const filteredIrregularAssignments = useMemo(() => {
    if (!searchedStuFilter) return [];
    return irregularAssignments.filter(
      (a) =>
        a.academicYear === searchedStuFilter.year &&
        a.department === searchedStuFilter.department &&
        a.className === searchedStuFilter.className &&
        a.shift === searchedStuFilter.shift &&
        a.section === searchedStuFilter.section &&
        a.group === searchedStuFilter.group
    );
  }, [irregularAssignments, searchedStuFilter]);

  const irregularByStudent = useMemo(() => {
    const map = new Map<string, StudentIrregularSubjectAssignment>();
    for (const a of filteredIrregularAssignments) {
      map.set(a.studentId, a);
    }
    return map;
  }, [filteredIrregularAssignments]);

  const toggleIrregSubject = (subId: string) => {
    setSelectedIrregSubjectIds((prev) =>
      prev.includes(subId) ? prev.filter((id) => id !== subId) : [...prev, subId]
    );
  };

  const handleAssignIrregularSubjects = async () => {
    if (!canEdit || !searchedStuFilter) return;
    if (checkedStudentIds.length === 0) {
      onToast('error', tx('Select at least one student.', 'কমপক্ষে একজন শিক্ষার্থী নির্বাচন করুন।'));
      return;
    }
    if (selectedIrregSubjectIds.length === 0) {
      onToast('error', tx('Select at least one subject.', 'কমপক্ষে একটি বিষয় নির্বাচন করুন।'));
      return;
    }

    const pickedSubs = candidateIrregularSubjects.filter((s) =>
      selectedIrregSubjectIds.includes(s.id)
    );
    const mapByStu = new Map<string, StudentIrregularSubjectAssignment>(
      irregularAssignments.map((a) => [a.studentId, a])
    );

    const sourceStudents =
      mode === 'ms-irregular-update'
        ? matchingStudents.filter((s) => irregularByStudent.has(s.id))
        : matchingStudents;

    for (const stu of sourceStudents) {
      if (!checkedStudentIds.includes(stu.id)) continue;
      const prev = mapByStu.get(stu.id);
      const mergedIds = Array.from(
        new Set([...(prev?.subjectIds || []), ...pickedSubs.map((p) => p.id)])
      );
      const mergedLabels = mergedIds.map((id) => {
        const found =
          candidateIrregularSubjects.find((s) => s.id === id) ||
          subjectsConfig.items.find((s) => s.id === id);
        return found ? `${found.code} - ${found.name}` : id;
      });
      mapByStu.set(stu.id, {
        id: `irreg_${stu.id}`,
        academicYear: searchedStuFilter.year,
        department: searchedStuFilter.department,
        className: searchedStuFilter.className,
        shift: searchedStuFilter.shift,
        section: searchedStuFilter.section,
        group: searchedStuFilter.group,
        studentId: stu.id,
        studentCode: stu.studentCode,
        roll: stu.roll,
        studentName: stu.name,
        subjectIds: mergedIds,
        subjectLabels: mergedLabels,
      });
    }

    const updated: SubjectsPayload = {
      ...subjectsConfig,
      irregularAssignments: Array.from(mapByStu.values()),
    };
    setCheckedStudentIds([]);
    setSelectedIrregSubjectIds([]);
    setIrregDropdownOpen(false);
    await persistSubjectsPayload(
      updated,
      tx('Irregular subjects assigned.', 'অনিয়মিত বিষয়সমূহ নির্ধারণ করা হয়েছে।')
    );
  };

  const handleUnassignIrregularSubjects = async () => {
    if (!canEdit || !searchedStuFilter) return;
    if (checkedStudentIds.length === 0) {
      onToast('error', tx('Select at least one student.', 'কমপক্ষে একজন শিক্ষার্থী নির্বাচন করুন।'));
      return;
    }

    const checkedSet = new Set(checkedStudentIds);
    const removeAllIfEmpty = selectedIrregSubjectIds.length === 0;
    const removeSet = new Set(selectedIrregSubjectIds);

    const nextList: StudentIrregularSubjectAssignment[] = [];
    for (const entry of irregularAssignments) {
      if (!checkedSet.has(entry.studentId)) {
        nextList.push(entry);
        continue;
      }
      if (removeAllIfEmpty) {
        continue;
      }
      const remainingIds = entry.subjectIds.filter((id) => !removeSet.has(id));
      if (remainingIds.length === 0) continue;
      const remainingLabels = remainingIds.map((id) => {
        const found =
          candidateIrregularSubjects.find((s) => s.id === id) ||
          subjectsConfig.items.find((s) => s.id === id);
        return found ? `${found.code} - ${found.name}` : id;
      });
      nextList.push({
        ...entry,
        subjectIds: remainingIds,
        subjectLabels: remainingLabels,
      });
    }

    const updated: SubjectsPayload = {
      ...subjectsConfig,
      irregularAssignments: nextList,
    };
    setCheckedStudentIds([]);
    setSelectedIrregSubjectIds([]);
    setIrregDropdownOpen(false);
    await persistSubjectsPayload(
      updated,
      tx('Unassigned irregular subject(s).', 'অনিয়মিত বিষয় বাতিল করা হয়েছে।')
    );
  };

  const handleRemoveSingleIrregularStudent = async (studentId: string) => {
    if (!canEdit) return;
    const updated: SubjectsPayload = {
      ...subjectsConfig,
      irregularAssignments: irregularAssignments.filter((a) => a.studentId !== studentId),
    };
    await persistSubjectsPayload(
      updated,
      tx('Removed irregular subject assignment.', 'অনিয়মিত বিষয় তালিকা থেকে সরানো হয়েছে।')
    );
  };

  // =========================================================================
  // Shared Student Search Filter Card (4.3, 4.4, 4.5)
  // =========================================================================
  const renderStudentFilterCard = () => (
    <section className="bg-white border border-[#bfdbfe] rounded-xl p-4 sm:p-5 shadow-xs">
      <form
        onSubmit={handleStudentFilterSearch}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end"
      >
        <div>
          <label className="block text-xs font-semibold text-[#0f172a] mb-1.5">
            {tx('Academic Year', 'একাডেমিক বছর')} <span className="text-rose-500">*</span>
          </label>
          <select
            value={stuFilterYear}
            onChange={(e) => setStuFilterYear(e.target.value)}
            className="w-full h-[42px] px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white text-slate-800"
          >
            {masterConfig.academicYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0f172a] mb-1.5">
            {tx('Department', 'ডিপার্টমেন্ট')} <span className="text-rose-500">*</span>
          </label>
          <select
            value={stuFilterDept}
            onChange={(e) => setStuFilterDept(e.target.value)}
            className="w-full h-[42px] px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white text-slate-800"
          >
            {masterConfig.departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0f172a] mb-1.5">
            {tx('Class-Shift-Section', 'শ্রেণি-শিফট-শাখা')} <span className="text-rose-500">*</span>
          </label>
          <select
            value={stuComboKey}
            onChange={(e) => setStuComboKey(e.target.value)}
            className="w-full h-[42px] px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white text-slate-800"
          >
            {mappingCombos.length === 0 ? (
              <option value="">{tx('No mapped class found', 'কোনো ম্যাপিং পাওয়া যায়নি')}</option>
            ) : (
              mappingCombos.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0f172a] mb-1.5">
            {tx('Group', 'গ্রুপ')} <span className="text-rose-500">*</span>
          </label>
          <select
            value={stuGroup}
            onChange={(e) => setStuGroup(e.target.value)}
            className="w-full h-[42px] px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white text-slate-800"
          >
            {availableGroupsForCombo.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        <div>
          <button
            type="submit"
            disabled={mappingCombos.length === 0}
            className="w-full h-[42px] inline-flex items-center justify-center gap-2 px-4 text-xs font-semibold text-white bg-gradient-to-r from-[#1e40af] to-[#2563eb] hover:opacity-95 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{tx('Search', 'খুঁজুন')}</span>
          </button>
        </div>
      </form>
    </section>
  );

  // =========================================================================
  // RENDER BY MODE
  // =========================================================================
  return (
    <div className="space-y-6">
      {!canEdit && (
        <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900">
          {tx(
            'You have read-only access to Subject Setup.',
            'এই পাতায় আপনার শুধুমাত্র দেখার অনুমতি রয়েছে।'
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* 4.1 SUBJECTS SCREEN (ms-subjects)                                   */}
      {/* =================================================================== */}
      {mode === 'ms-subjects' && (
        <>
          {/* Card 1: Add subjects to list + Request new subject */}
          <section className="bg-white border border-[#bfdbfe] rounded-xl p-4 sm:p-5 space-y-5 shadow-xs">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#0f172a]">
                {tx('Add subjects to list', 'তালিকায় বিষয় যুক্ত করুন')}
              </label>
              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                <div ref={catalogDropdownRef} className="relative flex-1">
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setCatalogDropdownOpen((p) => !p)}
                    className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs border border-[#bfdbfe] rounded-lg bg-white flex items-center justify-between gap-2 hover:border-[#2563eb] disabled:opacity-60"
                  >
                    <span
                      className={`truncate ${
                        selectedCatalogCodes.length > 0
                          ? 'text-slate-900 font-medium'
                          : 'text-slate-400'
                      }`}
                    >
                      {selectedCatalogCodes.length > 0
                        ? selectedCatalogCodes
                            .map((code) => {
                              const s = STANDARD_BOARD_SUBJECTS.find((b) => b.code === code);
                              return s ? `${s.code} - ${s.name}` : code;
                            })
                            .join(', ')
                        : tx('Select Subjects', 'বিষয়সমূহ নির্বাচন করুন')}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#2563eb] shrink-0 transition-transform duration-200 ${
                        catalogDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {catalogDropdownOpen && (
                    <div className="ip-anim-dropdown absolute left-0 right-0 mt-1.5 z-30 bg-white border border-[#bfdbfe] rounded-xl shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100">
                      {STANDARD_BOARD_SUBJECTS.map((sub) => {
                        const checked = selectedCatalogCodes.includes(sub.code);
                        const alreadyExists = subjectsConfig.items.some(
                          (it) =>
                            it.code.toLowerCase() === sub.code.toLowerCase() &&
                            it.name.toLowerCase() === sub.name.toLowerCase()
                        );
                        return (
                          <button
                            key={`${sub.code}-${sub.name}`}
                            type="button"
                            disabled={alreadyExists}
                            onClick={() => toggleCatalogCode(sub.code)}
                            className={`w-full px-3.5 py-2.5 text-left text-xs flex items-center justify-between gap-2 ${
                              alreadyExists
                                ? 'bg-slate-50 text-slate-400 cursor-not-allowed'
                                : checked
                                  ? 'bg-[#eff6ff] text-[#1e3a8a] font-semibold'
                                  : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span className="truncate">
                              <span className="font-mono tabular-nums mr-1.5">{sub.code}</span>
                              {sub.name}
                              {alreadyExists && (
                                <span className="ml-2 text-[11px] text-slate-400">
                                  ({tx('Added', 'যুক্ত আছে')})
                                </span>
                              )}
                            </span>
                            <span
                              className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                checked || alreadyExists
                                  ? 'bg-[#2563eb] border-[#2563eb] text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {(checked || alreadyExists) && <Check className="w-3 h-3" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!canEdit || saving || selectedCatalogCodes.length === 0}
                  onClick={handleEnlistSelected}
                  className="inline-flex items-center justify-center gap-2 px-5 h-[42px] text-xs font-semibold text-white bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] hover:opacity-95 disabled:opacity-45 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('Enlist', 'তালিকাভুক্ত করুন')}</span>
                </button>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4 space-y-3">
              <div className="text-xs font-semibold text-[#0f172a]">
                {tx(
                  'Subject not found? Request new subject here.',
                  'বিষয় খুঁজে পাওয়া যাচ্ছে না? এখানে নতুন বিষয় যোগ করুন।'
                )}
              </div>
              <form
                onSubmit={handleRequestNewSubject}
                className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {tx('Subject Name', 'বিষয়ের নাম')}
                  </label>
                  <input
                    type="text"
                    value={reqSubjectName}
                    onChange={(e) => setReqSubjectName(e.target.value)}
                    disabled={!canEdit}
                    placeholder={tx('Subject Name', 'বিষয়ের নাম')}
                    className="w-full h-[40px] px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {tx('Subject Code', 'বিষয় কোড')}
                  </label>
                  <input
                    type="text"
                    value={reqSubjectCode}
                    onChange={(e) => setReqSubjectCode(e.target.value)}
                    disabled={!canEdit}
                    placeholder={tx('Subject Code', 'বিষয় কোড')}
                    className="w-full h-[40px] px-3 text-xs font-mono tabular-nums border border-[#bfdbfe] rounded-lg bg-white"
                  />
                </div>
                <div>
                  <button
                    type="submit"
                    disabled={!canEdit || saving}
                    className="inline-flex items-center justify-center gap-2 px-5 h-[40px] text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{tx('Save', 'সংরক্ষণ করুন')}</span>
                  </button>
                </div>
              </form>
            </div>
          </section>

          {/* Card 2: New Subject (New to subject list) */}
          <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-hidden shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] flex flex-wrap items-center justify-between gap-3 bg-[#f8fafc]">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white text-xs font-bold">
                  {tx('New Subject', 'নতুন বিষয়')}
                </div>
                <span className="text-xs font-medium text-slate-600">
                  {tx('New to subject list', 'নতুন বিষয় তালিকা')}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={
                    !canEdit ||
                    saving ||
                    (subjectsConfig.pendingNewSubjects || []).length === 0
                  }
                  onClick={handleSaveNewSubjectsList}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] hover:opacity-95 disabled:opacity-45 rounded-lg whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{tx('Save list', 'তালিকা সংরক্ষণ')}</span>
                </button>
                <button
                  type="button"
                  disabled={
                    !canEdit ||
                    saving ||
                    (subjectsConfig.pendingNewSubjects || []).length === 0
                  }
                  onClick={handleClearNewSubjectsList}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-45 rounded-lg whitespace-nowrap"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>{tx('Clear', 'পরিষ্কার')}</span>
                </button>
              </div>
            </div>

            {(subjectsConfig.pendingNewSubjects || []).length === 0 ? (
              <div className="py-10 px-4 text-center">
                <p className="text-xs font-semibold text-slate-700">
                  {tx('No new subject added to the list.', 'তালিকায় কোনো নতুন বিষয় যোগ করা হয়নি।')}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {tx('There are no records to display.', 'প্রদর্শনের জন্য কোনো তথ্য নেই।')}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#eff6ff] border-b border-[#dbeafe] text-[#0f172a] font-semibold">
                      <th className="py-2.5 px-4">{tx('Subject Code', 'বিষয় কোড')}</th>
                      <th className="py-2.5 px-4">{tx('Subject Name', 'বিষয়ের নাম')}</th>
                      <th className="py-2.5 px-4 text-right">{tx('Action', 'অ্যাকশন')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(subjectsConfig.pendingNewSubjects || []).map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-slate-800">
                          {item.code}
                        </td>
                        <td className="py-2.5 px-4 text-slate-800">{item.name}</td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            disabled={!canEdit || saving}
                            onClick={() => handleRemovePendingItem(item.id)}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-md"
                            aria-label="Remove staged subject"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Card 3: Current Subjects */}
          <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-hidden shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] flex flex-wrap items-center justify-between gap-3 bg-[#f8fafc]">
              <div className="inline-flex items-center px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white text-xs font-bold">
                {tx('Current Subjects', 'বর্তমান বিষয়সমূহ')}
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="relative w-full sm:w-48">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={subjectSearch}
                    onChange={(e) => {
                      setSubjectSearch(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder={tx('Keyword Search', 'শব্দ দিয়ে খুঁজুন')}
                    className="h-9 pl-8 pr-3 text-xs border border-[#bfdbfe] rounded-lg bg-white w-full"
                  />
                </div>
                <button
                  type="button"
                  disabled={!canEdit || saving || subjectsConfig.items.length === 0}
                  onClick={handleUpdateShortNames}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] hover:opacity-95 disabled:opacity-45 rounded-lg whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{tx('Update Subject Short Name', 'সংক্ষিপ্ত নাম আপডেট')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSubjectSearch('');
                    setCheckedSubjectIds([]);
                    setCurrentPage(1);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>{tx('Clear', 'পরিষ্কার')}</span>
                </button>
              </div>
            </div>

            {/* Mobile Cards for Current Subjects */}
            <div className="md:hidden divide-y divide-slate-200">
              {paginatedSubjects.map((sub) => {
                const isChecked = checkedSubjectIds.includes(sub.id);
                return (
                  <div key={`msub-${sub.id}`} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() =>
                            setCheckedSubjectIds((prev) =>
                              prev.includes(sub.id)
                                ? prev.filter((id) => id !== sub.id)
                                : [...prev, sub.id]
                            )
                          }
                          aria-label={sub.name}
                          className="w-4 h-4 mt-0.5 rounded border-slate-300 accent-[#2563eb] shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">{sub.name}</p>
                          <p className="text-[11px] font-mono tabular-nums text-slate-500">{sub.code}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canEdit || saving}
                        onClick={() => setConfirmDeleteSubject(sub)}
                        aria-label="Delete subject"
                        className="p-2 text-rose-600 hover:bg-rose-50 rounded-md shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={shortNameDrafts[sub.id] ?? sub.shortName ?? ''}
                      onChange={(e) =>
                        setShortNameDrafts((prev) => ({
                          ...prev,
                          [sub.id]: e.target.value,
                        }))
                      }
                      placeholder={tx('Short name', 'সংক্ষিপ্ত নাম')}
                      className="w-full h-9 px-2.5 text-xs border border-[#dbeafe] rounded-md bg-white focus:outline-none focus:border-[#2563eb]"
                    />
                  </div>
                );
              })}
              {paginatedSubjects.length === 0 && (
                <div className="py-10 px-4 text-center text-xs text-slate-500">
                  {tx('No subjects match your search.', 'কোনো বিষয় পাওয়া যায়নি।')}
                </div>
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#eff6ff] border-b border-[#dbeafe] text-[#0f172a] font-semibold">
                    <th className="py-3 px-4 w-10">
                      <input
                        type="checkbox"
                        checked={
                          paginatedSubjects.length > 0 &&
                          paginatedSubjects.every((s) => checkedSubjectIds.includes(s.id))
                        }
                        onChange={() => {
                          const pageIds = paginatedSubjects.map((s) => s.id);
                          const allOnPage = pageIds.every((id) => checkedSubjectIds.includes(id));
                          if (allOnPage) {
                            setCheckedSubjectIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                          } else {
                            setCheckedSubjectIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                          }
                        }}
                        aria-label={tx('Select all visible subjects', 'দৃশ্যমান সব বিষয় নির্বাচন')}
                        className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
                      />
                    </th>
                    <th className="py-3 px-4">{tx('Subject Code', 'বিষয় কোড')}</th>
                    <th className="py-3 px-4">{tx('Subject Name', 'বিষয়ের নাম')}</th>
                    <th className="py-3 px-4 w-56">{tx('Subject Short Name', 'বিষয়ের সংক্ষিপ্ত নাম')}</th>
                    <th className="py-3 px-4 text-right">{tx('Action', 'অ্যাকশন')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {paginatedSubjects.map((sub) => {
                    const isChecked = checkedSubjectIds.includes(sub.id);
                    return (
                      <tr key={sub.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() =>
                              setCheckedSubjectIds((prev) =>
                                prev.includes(sub.id)
                                  ? prev.filter((id) => id !== sub.id)
                                  : [...prev, sub.id]
                              )
                            }
                            aria-label={sub.name}
                            className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
                          />
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-slate-800">
                          {sub.code}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">{sub.name}</td>
                        <td className="py-2.5 px-4">
                          <input
                            type="text"
                            disabled={!canEdit}
                            value={shortNameDrafts[sub.id] ?? sub.shortName ?? ''}
                            onChange={(e) =>
                              setShortNameDrafts((prev) => ({
                                ...prev,
                                [sub.id]: e.target.value,
                              }))
                            }
                            placeholder={tx('Short name', 'সংক্ষিপ্ত নাম')}
                            className="w-full h-8 px-2.5 text-xs border border-[#dbeafe] rounded-md bg-white focus:outline-none focus:border-[#2563eb]"
                          />
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            disabled={!canEdit || saving}
                            onClick={() => setConfirmDeleteSubject(sub)}
                            aria-label="Delete subject"
                            title={tx('Delete subject', 'বিষয় মুছে ফেলুন')}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-md"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {paginatedSubjects.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-500">
                        {tx('No subjects match your search.', 'কোনো বিষয় পাওয়া যায়নি।')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer matching reference */}
            <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>{tx('Rows', 'সারি')}:</span>
                <select
                  value={rowsPerPage}
                  onChange={(e) => {
                    setRowsPerPage(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="h-8 px-2 border border-slate-300 rounded-md bg-white text-xs"
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                </select>
              </div>

              <div className="flex items-center gap-3">
                <span className="font-mono tabular-nums">
                  {filteredCurrentSubjects.length === 0
                    ? '0-0 of 0'
                    : `${(safePage - 1) * rowsPerPage + 1}-${Math.min(
                        safePage * rowsPerPage,
                        filteredCurrentSubjects.length
                      )} of ${filteredCurrentSubjects.length}`}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage(1)}
                    className="p-1.5 rounded border border-slate-200 bg-white disabled:opacity-40"
                    aria-label="First page"
                  >
                    <ChevronsLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded border border-slate-200 bg-white disabled:opacity-40"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2.5 py-1 font-semibold text-slate-800 tabular-nums">
                    {safePage}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded border border-slate-200 bg-white disabled:opacity-40"
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage(totalPages)}
                    className="p-1.5 rounded border border-slate-200 bg-white disabled:opacity-40"
                    aria-label="Last page"
                  >
                    <ChevronsRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </section>
        </>
      )}

      {/* =================================================================== */}
      {/* 4.2 SUBJECT CONFIGURATION SCREEN (ms-subject-configure)             */}
      {/* =================================================================== */}
      {mode === 'ms-subject-configure' && (
        <>
          <section className="bg-white border border-[#bfdbfe] rounded-xl p-4 sm:p-5 shadow-xs">
            <form
              onSubmit={handleCfgSearch}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end"
            >
              <div>
                <label className="block text-xs font-semibold text-[#0f172a] mb-1.5">
                  {tx('Academic Year', 'একাডেমিক বছর')} <span className="text-rose-500">*</span>
                </label>
                <select
                  value={cfgYear}
                  onChange={(e) => setCfgYear(e.target.value)}
                  className="w-full h-[42px] px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white text-slate-800"
                >
                  {masterConfig.academicYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0f172a] mb-1.5">
                  {tx('Department', 'ডিপার্টমেন্ট')} <span className="text-rose-500">*</span>
                </label>
                <select
                  value={cfgDept}
                  onChange={(e) => setCfgDept(e.target.value)}
                  className="w-full h-[42px] px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white text-slate-800"
                >
                  {masterConfig.departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0f172a] mb-1.5">
                  {tx('Class', 'শ্রেণি')} <span className="text-rose-500">*</span>
                </label>
                <select
                  value={cfgClass}
                  onChange={(e) => setCfgClass(e.target.value)}
                  className="w-full h-[42px] px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white text-slate-800"
                >
                  {cfgClassOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <button
                  type="submit"
                  className="w-full h-[42px] inline-flex items-center justify-center gap-2 px-4 text-xs font-semibold text-white bg-gradient-to-r from-[#1e40af] to-[#2563eb] hover:opacity-95 rounded-lg whitespace-nowrap"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{tx('Search', 'খুঁজুন')}</span>
                </button>
              </div>
            </form>
          </section>

          {/* Card 2: Subject Configuration */}
          <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-visible shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] flex flex-wrap items-center justify-between gap-3 bg-[#f8fafc] rounded-t-xl">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <div className="inline-flex items-center px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white text-xs font-bold">
                  {tx('Subject Configuration', 'বিষয় কনফিগারেশন')}
                </div>
                {searchedCfgFilter && (
                  <span className="text-xs text-slate-600 font-medium">
                    {searchedCfgFilter.department} · {searchedCfgFilter.className} ·{' '}
                    <span className="font-mono tabular-nums">{searchedCfgFilter.year}</span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!canEdit || !searchedCfgFilter || activeConfiguredRows.length === 0}
                  onClick={() => setCopyModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1e3a8a] bg-[#eff6ff] border border-[#bfdbfe] hover:bg-[#dbeafe] disabled:opacity-45 rounded-lg whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{tx('Copy To', 'কপি করুন')}</span>
                </button>
                <button
                  type="button"
                  disabled={!canEdit || saving || !searchedCfgFilter || cfgDraftRows.length === 0}
                  onClick={handleApplyConfigEdits}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] hover:opacity-95 disabled:opacity-45 rounded-lg whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{tx('Apply', 'প্রয়োগ করুন')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCfgKeywordSearch('');
                    setSelectedConfigAddIds([]);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>{tx('Clear', 'পরিষ্কার')}</span>
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
                <div ref={configDropdownRef} className="relative flex-1">
                  <button
                    type="button"
                    disabled={!canEdit || !searchedCfgFilter}
                    onClick={() => setConfigDropdownOpen((p) => !p)}
                    className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs border border-[#bfdbfe] rounded-lg bg-white flex items-center justify-between gap-2 disabled:opacity-55"
                  >
                    <span className="truncate text-slate-700">
                      {selectedConfigAddIds.length > 0
                        ? `${selectedConfigAddIds.length} ${tx('subject(s) selected', 'টি বিষয় নির্বাচিত')}`
                        : tx(
                            'Add Subject(s) to the configuration',
                            'কনফিগারেশনে বিষয়সমূহ যুক্ত করুন'
                          )}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#2563eb] shrink-0 transition-transform duration-200 ${
                        configDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {configDropdownOpen && (
                    <div className="ip-anim-dropdown absolute left-0 right-0 mt-1.5 z-30 bg-white border border-[#bfdbfe] rounded-xl shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100">
                      {availableSubjectsForConfig.length === 0 ? (
                        <div className="p-3 text-xs text-slate-500 text-center">
                          {tx('All active subjects are already configured.', 'সব সক্রিয় বিষয় ইতোমধ্যেই যুক্ত আছে।')}
                        </div>
                      ) : (
                        availableSubjectsForConfig.map((sub) => {
                          const checked = selectedConfigAddIds.includes(sub.id);
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() =>
                                setSelectedConfigAddIds((prev) =>
                                  prev.includes(sub.id)
                                    ? prev.filter((id) => id !== sub.id)
                                    : [...prev, sub.id]
                                )
                              }
                              className={`w-full px-3.5 py-2.5 text-left text-xs flex items-center justify-between gap-2 ${
                                checked ? 'bg-[#eff6ff] text-[#1e3a8a] font-semibold' : 'hover:bg-slate-50'
                              }`}
                            >
                              <span className="truncate">
                                <span className="font-mono tabular-nums mr-1.5">{sub.code}</span>
                                {sub.name}
                              </span>
                              <span
                                className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                  checked
                                    ? 'bg-[#2563eb] border-[#2563eb] text-white'
                                    : 'border-slate-300 bg-white'
                                }`}
                              >
                                {checked && <Check className="w-3 h-3" />}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!canEdit || saving || !searchedCfgFilter || selectedConfigAddIds.length === 0}
                  onClick={handleAddSelectedToConfig}
                  className="inline-flex items-center justify-center gap-2 px-4 h-[42px] text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-45 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('Add Selected', 'নির্বাচিত যোগ করুন')}</span>
                </button>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={cfgKeywordSearch}
                    onChange={(e) => setCfgKeywordSearch(e.target.value)}
                    placeholder={tx('Keyword Search', 'শব্দ দিয়ে খুঁজুন')}
                    className="h-[42px] pl-8 pr-3 text-xs border border-[#bfdbfe] rounded-lg bg-white w-full md:w-48"
                  />
                </div>
              </div>

              <div className="text-xs text-slate-600 font-mono tabular-nums">
                {tx('Total subjects', 'মোট বিষয়')}: {activeConfiguredRows.length} ·{' '}
                {tx('Available', 'উপলব্ধ')}: {availableSubjectsForConfig.length}
              </div>
            </div>

            {!searchedCfgFilter ? (
              <div className="py-10 px-4 text-center border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-700">
                  {tx(
                    'Select Academic Year, Department, and Class then click Search.',
                    'একাডেমিক বছর, ডিপার্টমেন্ট ও শ্রেণি নির্বাচন করে খুঁজুন ক্লিক করুন।'
                  )}
                </p>
              </div>
            ) : filteredConfiguredRows.length === 0 ? (
              <div className="py-10 px-4 text-center border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-700">
                  {tx('No institute subjects found.', 'কোনো কনফিগারকৃত বিষয় পাওয়া যায়নি।')}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {tx('There are no records to display.', 'প্রদর্শনের জন্য কোনো তথ্য নেই।')}
                </p>
              </div>
            ) : (
              <>
              {/* Mobile Cards for Configured Subjects */}
              <div className="md:hidden border-t border-slate-200 divide-y divide-slate-200">
                {filteredConfiguredRows.map((row) => (
                  <div key={`mcfg-${row.id}`} className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">{row.subjectName}</p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500">{row.subjectCode}</p>
                      </div>
                      <button
                        type="button"
                        disabled={!canEdit || saving}
                        onClick={() => handleRemoveConfiguredSubject(row.id)}
                        className="p-2 text-rose-600 hover:bg-rose-50 rounded-md shrink-0"
                        aria-label="Remove configured subject"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-1">{tx('Type', 'ধরন')}</label>
                      <select
                        disabled={!canEdit}
                        value={row.subjectType}
                        onChange={(e) => {
                          const nextType = e.target.value as SubjectItem['subjectType'];
                          setCfgDraftRows((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, subjectType: nextType } : r))
                          );
                        }}
                        className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white"
                      >
                        <option value="Compulsory">Compulsory</option>
                        <option value="Group">Group</option>
                        <option value="Optional (4th)">Optional (4th)</option>
                        <option value="Practical">Practical</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">{tx('Full', 'পূর্ণমান')}</label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={10}
                          disabled={!canEdit}
                          value={row.fullMarks}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setCfgDraftRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, fullMarks: val } : r))
                            );
                          }}
                          className="w-full h-9 px-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">{tx('Pass', 'পাশ')}</label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          disabled={!canEdit}
                          value={row.passMarks}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setCfgDraftRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, passMarks: val } : r))
                            );
                          }}
                          className="w-full h-9 px-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">{tx('Serial', 'সিরিয়াল')}</label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={1}
                          disabled={!canEdit}
                          value={row.serial}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 1;
                            setCfgDraftRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, serial: val } : r))
                            );
                          }}
                          className="w-full h-9 px-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto border-t border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#eff6ff] border-b border-[#dbeafe] text-[#0f172a] font-semibold">
                      <th className="py-2.5 px-4">{tx('Code', 'কোড')}</th>
                      <th className="py-2.5 px-4">{tx('Subject Name', 'বিষয়ের নাম')}</th>
                      <th className="py-2.5 px-4">{tx('Type', 'ধরন')}</th>
                      <th className="py-2.5 px-4 w-28">{tx('Full Marks', 'পূর্ণমান')}</th>
                      <th className="py-2.5 px-4 w-28">{tx('Pass Marks', 'পাশ নম্বর')}</th>
                      <th className="py-2.5 px-4 w-24">{tx('Serial', 'সিরিয়াল')}</th>
                      <th className="py-2.5 px-4 text-right">{tx('Action', 'অ্যাকশন')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredConfiguredRows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-slate-800">
                          {row.subjectCode}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">{row.subjectName}</td>
                        <td className="py-2.5 px-4">
                          <select
                            disabled={!canEdit}
                            value={row.subjectType}
                            onChange={(e) => {
                              const nextType = e.target.value as SubjectItem['subjectType'];
                              setCfgDraftRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, subjectType: nextType } : r
                                )
                              );
                            }}
                            className="h-8 px-2 text-xs border border-slate-300 rounded-md bg-white"
                          >
                            <option value="Compulsory">Compulsory</option>
                            <option value="Group">Group</option>
                            <option value="Optional (4th)">Optional (4th)</option>
                            <option value="Practical">Practical</option>
                          </select>
                        </td>
                        <td className="py-2.5 px-4">
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min={10}
                            disabled={!canEdit}
                            value={row.fullMarks}
                            onChange={(e) => {
                              const val = Number(e.target.value) || 0;
                              setCfgDraftRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, fullMarks: val } : r
                                )
                              );
                            }}
                            className="w-20 h-8 px-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-2.5 px-4">
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min={0}
                            disabled={!canEdit}
                            value={row.passMarks}
                            onChange={(e) => {
                              const val = Number(e.target.value) || 0;
                              setCfgDraftRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, passMarks: val } : r
                                )
                              );
                            }}
                            className="w-20 h-8 px-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-2.5 px-4">
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min={1}
                            disabled={!canEdit}
                            value={row.serial}
                            onChange={(e) => {
                              const val = Number(e.target.value) || 1;
                              setCfgDraftRows((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, serial: val } : r))
                              );
                            }}
                            className="w-16 h-8 px-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                          />
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            disabled={!canEdit || saving}
                            onClick={() => handleRemoveConfiguredSubject(row.id)}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-md"
                            aria-label="Remove configured subject"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </section>

          {/* Card 3: Current Configuration */}
          <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-hidden shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] bg-[#f8fafc]">
              <div className="inline-flex items-center px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white text-xs font-bold">
                {tx('Current Configuration', 'বর্তমান কনফিগারেশন')}
              </div>
            </div>

            {/* Mobile Cards for Current Configuration */}
            <div className="md:hidden divide-y divide-slate-200">
              {configurationSummaryGroups.map((g) => (
                <div key={`mgrp-${g.year}-${g.department}-${g.className}`} className="p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">
                      {g.department} · {g.className}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                      {g.year} · {tx('Subjects', 'বিষয়')}: {g.count} · {tx('4th', '৪র্থ')}: {g.fourthCount}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCfgYear(g.year);
                      setCfgDept(g.department);
                      setCfgClass(g.className);
                      setSearchedCfgFilter({
                        year: g.year,
                        department: g.department,
                        className: g.className,
                      });
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-[#2563eb] bg-[#eff6ff] rounded-md shrink-0"
                  >
                    {tx('Open', 'দেখুন')}
                  </button>
                </div>
              ))}
              {configurationSummaryGroups.length === 0 && (
                <div className="py-8 px-4 text-center text-xs text-slate-500">
                  {tx(
                    'No class subject configurations saved yet.',
                    'এখনো কোনো শ্রেণির বিষয় কনফিগারেশন সংরক্ষিত হয়নি।'
                  )}
                </div>
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#eff6ff] border-b border-[#dbeafe] text-[#0f172a] font-semibold">
                    <th className="py-2.5 px-4">{tx('Academic Year', 'বছর')}</th>
                    <th className="py-2.5 px-4">{tx('Department', 'ডিপার্টমেন্ট')}</th>
                    <th className="py-2.5 px-4">{tx('Class', 'শ্রেণি')}</th>
                    <th className="py-2.5 px-4 text-right">{tx('Configured Subjects', 'মোট বিষয়')}</th>
                    <th className="py-2.5 px-4 text-right">{tx('4th Subjects', '৪র্থ বিষয়')}</th>
                    <th className="py-2.5 px-4 text-right">{tx('Action', 'অ্যাকশন')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {configurationSummaryGroups.map((g) => (
                    <tr key={`${g.year}-${g.department}-${g.className}`} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono tabular-nums">{g.year}</td>
                      <td className="py-2.5 px-4 font-semibold text-slate-900">{g.department}</td>
                      <td className="py-2.5 px-4 text-slate-800">{g.className}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{g.count}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{g.fourthCount}</td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setCfgYear(g.year);
                            setCfgDept(g.department);
                            setCfgClass(g.className);
                            setSearchedCfgFilter({
                              year: g.year,
                              department: g.department,
                              className: g.className,
                            });
                          }}
                          className="px-3 py-1 text-xs font-semibold text-[#2563eb] hover:bg-[#eff6ff] rounded-md"
                        >
                          {tx('Open', 'দেখুন')}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {configurationSummaryGroups.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        {tx(
                          'No class subject configurations saved yet.',
                          'এখনো কোনো শ্রেণির বিষয় কনফিগারেশন সংরক্ষিত হয়নি।'
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* =================================================================== */}
      {/* 4.3 FOURTH SUBJECT ASSIGN / MANAGE (ms-fourth-subject-assign)       */}
      {/* =================================================================== */}
      {mode === 'ms-fourth-subject-assign' && (
        <>
          {renderStudentFilterCard()}

          {/* Card 2: Fourth Subject Assign / Manage */}
          <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-hidden shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] flex flex-wrap items-center justify-between gap-3 bg-[#f8fafc]">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <div className="inline-flex items-center px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white text-xs font-bold">
                  {tx('Fourth Subject Assign / Manage', '৪র্থ বিষয় নির্ধারণ ও ব্যবস্থাপনা')}
                </div>
                <span className="text-xs font-semibold text-slate-600 font-mono tabular-nums">
                  {tx('Total', 'মোট')}: {matchingStudents.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <select
                  value={selectedFourthSubjectId}
                  onChange={(e) => setSelectedFourthSubjectId(e.target.value)}
                  disabled={!canEdit || !searchedStuFilter}
                  className="h-9 px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white text-slate-800 w-full sm:w-auto min-w-0"
                >
                  <option value="">{tx('Select 4th Subject', '৪র্থ বিষয় নির্বাচন করুন')}</option>
                  {candidateFourthSubjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.code} - {sub.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={
                    !canEdit ||
                    saving ||
                    !searchedStuFilter ||
                    checkedStudentIds.length === 0 ||
                    !selectedFourthSubjectId
                  }
                  onClick={handleAssignFourthSubject}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] hover:opacity-95 disabled:opacity-45 rounded-lg whitespace-nowrap flex-1 sm:flex-none"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>{tx('Assign', 'নির্ধারণ করুন')}</span>
                </button>
                <button
                  type="button"
                  disabled={!canEdit || saving || !searchedStuFilter || checkedStudentIds.length === 0}
                  onClick={() => handleUnassignFourthSubject()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 disabled:opacity-45 rounded-lg whitespace-nowrap flex-1 sm:flex-none"
                >
                  <UserMinus className="w-3.5 h-3.5" />
                  <span>{tx('Unassign', 'বাতিল করুন')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCheckedStudentIds([]);
                    setSelectedFourthSubjectId('');
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>{tx('Clear', 'পরিষ্কার')}</span>
                </button>
              </div>
            </div>

            {!searchedStuFilter || matchingStudents.length === 0 ? (
              <div className="py-10 px-4 text-center">
                <p className="text-xs font-semibold text-slate-700">
                  {tx('No Data Found', 'কোনো তথ্য পাওয়া যায়নি')}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {tx('There are no records to display.', 'প্রদর্শনের জন্য কোনো তথ্য নেই।')}
                </p>
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200">
                  <div className="px-4 py-2.5 bg-[#eff6ff] flex items-center justify-between text-xs font-semibold text-[#0f172a]">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={
                          matchingStudents.length > 0 &&
                          checkedStudentIds.length === matchingStudents.length
                        }
                        onChange={() =>
                          setCheckedStudentIds(
                            checkedStudentIds.length === matchingStudents.length
                              ? []
                              : matchingStudents.map((s) => s.id)
                          )
                        }
                        className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
                      />
                      <span>{tx('Select All Students', 'সকল শিক্ষার্থী নির্বাচন')}</span>
                    </label>
                    <span className="font-mono tabular-nums text-[11px] text-[#1e40af]">
                      {checkedStudentIds.length}/{matchingStudents.length}
                    </span>
                  </div>
                  {matchingStudents.map((stu) => {
                    const assigned = fourthAssignmentByStudent.get(stu.id);
                    const checked = checkedStudentIds.includes(stu.id);
                    return (
                      <div key={stu.id} className="p-3.5 flex items-start gap-3 text-xs">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setCheckedStudentIds((prev) =>
                              prev.includes(stu.id)
                                ? prev.filter((id) => id !== stu.id)
                                : [...prev, stu.id]
                            )
                          }
                          className="w-4 h-4 mt-0.5 rounded border-slate-300 accent-[#2563eb] shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-semibold text-slate-900">{stu.name}</span>
                            <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-700">
                              {tx('Roll', 'রোল')}: {stu.roll}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {stu.studentCode} · {stu.group}
                          </div>
                          <div className="text-[11px]">
                            <span className="text-slate-500">{tx('4th Subject', '৪র্থ বিষয়')}: </span>
                            {assigned ? (
                              <span className="font-semibold text-[#1e3a8a]">
                                {assigned.subjectCode} - {assigned.subjectName}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#eff6ff] border-b border-[#dbeafe] text-[#0f172a] font-semibold">
                        <th className="py-3 px-4 w-10">
                          <input
                            type="checkbox"
                            checked={
                              matchingStudents.length > 0 &&
                              checkedStudentIds.length === matchingStudents.length
                            }
                            onChange={() =>
                              setCheckedStudentIds(
                                checkedStudentIds.length === matchingStudents.length
                                  ? []
                                  : matchingStudents.map((s) => s.id)
                              )
                            }
                            className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
                          />
                        </th>
                        <th className="py-3 px-4">{tx('Roll', 'রোল')}</th>
                        <th className="py-3 px-4">{tx('Student ID', 'শিক্ষার্থী আইডি')}</th>
                        <th className="py-3 px-4">{tx('Student Name', 'শিক্ষার্থীর নাম')}</th>
                        <th className="py-3 px-4">{tx('Group', 'গ্রুপ')}</th>
                        <th className="py-3 px-4">{tx('Current 4th Subject', 'বর্তমান ৪র্থ বিষয়')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {matchingStudents.map((stu) => {
                        const assigned = fourthAssignmentByStudent.get(stu.id);
                        const checked = checkedStudentIds.includes(stu.id);
                        return (
                          <tr key={stu.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setCheckedStudentIds((prev) =>
                                    prev.includes(stu.id)
                                      ? prev.filter((id) => id !== stu.id)
                                      : [...prev, stu.id]
                                  )
                                }
                                className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
                              />
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums font-semibold">
                              {stu.roll}
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                              {stu.studentCode}
                            </td>
                            <td className="py-2.5 px-4 font-medium text-slate-900">{stu.name}</td>
                            <td className="py-2.5 px-4 text-slate-600">{stu.group}</td>
                            <td className="py-2.5 px-4">
                              {assigned ? (
                                <span className="font-semibold text-[#1e3a8a]">
                                  {assigned.subjectCode} - {assigned.subjectName}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          {/* Card 3: Assign Subjects to Students */}
          <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-hidden shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] bg-[#f8fafc]">
              <div className="inline-flex items-center px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white text-xs font-bold">
                {tx('Assign Subjects to Students', 'শিক্ষার্থীদের নির্ধারিত বিষয়সমূহ')}
              </div>
            </div>
            <div className="md:hidden divide-y divide-slate-200">
              {filteredFourthAssignments.map((row) => (
                <div key={row.id} className="p-3.5 flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0 space-y-1">
                    <div className="font-medium text-slate-900">{row.studentName}</div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500">
                      {tx('Roll', 'রোল')}: {row.roll} · {row.studentCode}
                    </div>
                    <div className="font-semibold text-[#1e3a8a]">
                      {row.subjectCode} - {row.subjectName}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!canEdit || saving}
                    onClick={() => handleUnassignFourthSubject([row.studentId])}
                    className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-md shrink-0"
                    aria-label="Remove 4th subject"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {filteredFourthAssignments.length === 0 && (
                <div className="py-8 px-4 text-center text-xs text-slate-500">
                  {tx('No 4th subjects assigned for this selection yet.', 'এখনো কোনো শিক্ষার্থীর ৪র্থ বিষয় নির্ধারণ করা হয়নি।')}
                </div>
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#eff6ff] border-b border-[#dbeafe] text-[#0f172a] font-semibold">
                    <th className="py-2.5 px-4">{tx('Roll', 'রোল')}</th>
                    <th className="py-2.5 px-4">{tx('Student ID', 'আইডি')}</th>
                    <th className="py-2.5 px-4">{tx('Student Name', 'শিক্ষার্থীর নাম')}</th>
                    <th className="py-2.5 px-4">{tx('4th Subject', '৪র্থ বিষয়')}</th>
                    <th className="py-2.5 px-4 text-right">{tx('Action', 'অ্যাকশন')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredFourthAssignments.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono tabular-nums font-semibold">{row.roll}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                        {row.studentCode}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{row.studentName}</td>
                      <td className="py-2.5 px-4 font-semibold text-[#1e3a8a]">
                        {row.subjectCode} - {row.subjectName}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={!canEdit || saving}
                          onClick={() => handleUnassignFourthSubject([row.studentId])}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-md"
                          aria-label="Remove 4th subject"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredFourthAssignments.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        {tx('No 4th subjects assigned for this selection yet.', 'এখনো কোনো শিক্ষার্থীর ৪র্থ বিষয় নির্ধারণ করা হয়নি।')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* =================================================================== */}
      {/* 4.4 IRREGULAR SUBJECT ASSIGN (ms-irregular-assign)                  */}
      {/* =================================================================== */}
      {mode === 'ms-irregular-assign' && (
        <>
          {renderStudentFilterCard()}

          <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-visible shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] flex flex-wrap items-center justify-between gap-3 bg-[#f8fafc] rounded-t-xl">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <div className="inline-flex items-center px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white text-xs font-bold">
                  {tx('Irregular Subject Assign', 'অনিয়মিত বিষয় নির্ধারণ')}
                </div>
                <span className="text-xs font-semibold text-slate-600 font-mono tabular-nums">
                  {tx('Total Records', 'মোট রেকর্ড')}: {matchingStudents.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div ref={irregDropdownRef} className="relative w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={!canEdit || !searchedStuFilter}
                    onClick={() => setIrregDropdownOpen((p) => !p)}
                    className="h-9 px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white flex items-center gap-2 w-full sm:w-auto sm:min-w-[200px] justify-between disabled:opacity-55"
                  >
                    <span className="truncate">
                      {selectedIrregSubjectIds.length > 0
                        ? `${selectedIrregSubjectIds.length} ${tx('subject(s)', 'টি বিষয়')}`
                        : tx('Select Irregular Subjects', 'অনিয়মিত বিষয় নির্বাচন')}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-[#2563eb] shrink-0" />
                  </button>
                  {irregDropdownOpen && (
                    <div className="absolute left-0 sm:left-auto right-0 mt-1.5 z-30 w-full sm:w-72 bg-white border border-[#bfdbfe] rounded-xl shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100">
                      {candidateIrregularSubjects.map((sub) => {
                        const checked = selectedIrregSubjectIds.includes(sub.id);
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => toggleIrregSubject(sub.id)}
                            className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 ${
                              checked ? 'bg-[#eff6ff] text-[#1e3a8a] font-semibold' : 'hover:bg-slate-50'
                            }`}
                          >
                            <span className="truncate">
                              {sub.code} - {sub.name}
                            </span>
                            {checked && <Check className="w-3.5 h-3.5 text-[#2563eb] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={
                    !canEdit ||
                    saving ||
                    !searchedStuFilter ||
                    checkedStudentIds.length === 0 ||
                    selectedIrregSubjectIds.length === 0
                  }
                  onClick={handleAssignIrregularSubjects}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] hover:opacity-95 disabled:opacity-45 rounded-lg whitespace-nowrap w-full sm:w-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('Assign Irregular Subject', 'অনিয়মিত বিষয় যুক্ত করুন')}</span>
                </button>
              </div>
            </div>

            {!searchedStuFilter || matchingStudents.length === 0 ? (
              <div className="py-10 px-4 text-center">
                <p className="text-xs font-semibold text-slate-700">
                  {tx('No Data Found', 'কোনো তথ্য পাওয়া যায়নি')}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {tx('There are no records to display.', 'প্রদর্শনের জন্য কোনো তথ্য নেই।')}
                </p>
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200">
                  <div className="px-4 py-2.5 bg-[#eff6ff] flex items-center justify-between text-xs font-semibold text-[#0f172a]">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={
                          matchingStudents.length > 0 &&
                          checkedStudentIds.length === matchingStudents.length
                        }
                        onChange={() =>
                          setCheckedStudentIds(
                            checkedStudentIds.length === matchingStudents.length
                              ? []
                              : matchingStudents.map((s) => s.id)
                          )
                        }
                        className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
                      />
                      <span>{tx('Select All Students', 'সকল শিক্ষার্থী নির্বাচন')}</span>
                    </label>
                    <span className="font-mono tabular-nums text-[11px] text-[#1e40af]">
                      {checkedStudentIds.length}/{matchingStudents.length}
                    </span>
                  </div>
                  {matchingStudents.map((stu) => {
                    const entry = irregularByStudent.get(stu.id);
                    const checked = checkedStudentIds.includes(stu.id);
                    return (
                      <div key={stu.id} className="p-3.5 flex items-start gap-3 text-xs">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setCheckedStudentIds((prev) =>
                              prev.includes(stu.id)
                                ? prev.filter((id) => id !== stu.id)
                                : [...prev, stu.id]
                            )
                          }
                          className="w-4 h-4 mt-0.5 rounded border-slate-300 accent-[#2563eb] shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-medium text-slate-900">{stu.name}</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-700">
                              {tx('Roll', 'রোল')}: {stu.roll}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500">
                            {stu.studentCode}
                          </div>
                          <div className="text-[11px] text-slate-700">
                            {entry ? entry.subjectLabels.join(', ') : <span className="text-slate-400">—</span>}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#eff6ff] border-b border-[#dbeafe] text-[#0f172a] font-semibold">
                        <th className="py-3 px-4 w-10">
                          <input
                            type="checkbox"
                            checked={
                              matchingStudents.length > 0 &&
                              checkedStudentIds.length === matchingStudents.length
                            }
                            onChange={() =>
                              setCheckedStudentIds(
                                checkedStudentIds.length === matchingStudents.length
                                  ? []
                                  : matchingStudents.map((s) => s.id)
                              )
                            }
                            className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
                          />
                        </th>
                        <th className="py-3 px-4">{tx('Roll', 'রোল')}</th>
                        <th className="py-3 px-4">{tx('Student ID', 'শিক্ষার্থী আইডি')}</th>
                        <th className="py-3 px-4">{tx('Student Name', 'শিক্ষার্থীর নাম')}</th>
                        <th className="py-3 px-4">{tx('Assigned Irregular Subjects', 'অনিয়মিত বিষয়সমূহ')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {matchingStudents.map((stu) => {
                        const entry = irregularByStudent.get(stu.id);
                        const checked = checkedStudentIds.includes(stu.id);
                        return (
                          <tr key={stu.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setCheckedStudentIds((prev) =>
                                    prev.includes(stu.id)
                                      ? prev.filter((id) => id !== stu.id)
                                      : [...prev, stu.id]
                                  )
                                }
                                className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
                              />
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums font-semibold">{stu.roll}</td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                              {stu.studentCode}
                            </td>
                            <td className="py-2.5 px-4 font-medium text-slate-900">{stu.name}</td>
                            <td className="py-2.5 px-4 text-slate-700">
                              {entry ? entry.subjectLabels.join(', ') : <span className="text-slate-400">—</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-hidden shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] bg-[#f8fafc]">
              <div className="inline-flex items-center px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white text-xs font-bold">
                {tx('Irregular Students', 'অনিয়মিত শিক্ষার্থীবৃন্দ')}
              </div>
            </div>
            <div className="md:hidden divide-y divide-slate-200">
              {filteredIrregularAssignments.map((a) => (
                <div key={a.id} className="p-3.5 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-medium text-slate-900">{a.studentName}</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-700">
                      {tx('Roll', 'রোল')}: {a.roll}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500">{a.studentCode}</div>
                  <div className="text-[11px] text-slate-700">{a.subjectLabels.join(', ')}</div>
                </div>
              ))}
              {filteredIrregularAssignments.length === 0 && (
                <div className="py-8 px-4 text-center text-xs text-slate-500">
                  {tx('No irregular students recorded for this filter.', 'এই শ্রেণিতে কোনো অনিয়মিত শিক্ষার্থী নেই।')}
                </div>
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#eff6ff] border-b border-[#dbeafe] text-[#0f172a] font-semibold">
                    <th className="py-2.5 px-4">{tx('Roll', 'রোল')}</th>
                    <th className="py-2.5 px-4">{tx('Student ID', 'আইডি')}</th>
                    <th className="py-2.5 px-4">{tx('Student Name', 'নাম')}</th>
                    <th className="py-2.5 px-4">{tx('Subjects', 'বিষয়সমূহ')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredIrregularAssignments.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono tabular-nums font-semibold">{a.roll}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">{a.studentCode}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{a.studentName}</td>
                      <td className="py-2.5 px-4 text-slate-700">{a.subjectLabels.join(', ')}</td>
                    </tr>
                  ))}
                  {filteredIrregularAssignments.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-500">
                        {tx('No irregular students recorded for this filter.', 'এই শ্রেণিতে কোনো অনিয়মিত শিক্ষার্থী নেই।')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* =================================================================== */}
      {/* 4.5 IRREGULAR SUBJECT UPDATE (ms-irregular-update)                  */}
      {/* =================================================================== */}
      {mode === 'ms-irregular-update' && (
        <>
          {renderStudentFilterCard()}

          <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-visible shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] flex flex-wrap items-center justify-between gap-3 bg-[#f8fafc] rounded-t-xl">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <div className="inline-flex items-center px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white text-xs font-bold">
                  {tx('Irregular Subject Update', 'অনিয়মিত বিষয় আপডেট')}
                </div>
                <span className="text-xs font-semibold text-slate-600 font-mono tabular-nums">
                  {tx('Total Records', 'মোট রেকর্ড')}: {filteredIrregularAssignments.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div ref={irregDropdownRef} className="relative w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={!canEdit || !searchedStuFilter}
                    onClick={() => setIrregDropdownOpen((p) => !p)}
                    className="h-9 px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white flex items-center gap-2 w-full sm:w-auto sm:min-w-[190px] justify-between disabled:opacity-55"
                  >
                    <span className="truncate">
                      {selectedIrregSubjectIds.length > 0
                        ? `${selectedIrregSubjectIds.length} ${tx('subject(s)', 'টি বিষয়')}`
                        : tx('Select Subjects', 'বিষয় নির্বাচন করুন')}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-[#2563eb] shrink-0" />
                  </button>
                  {irregDropdownOpen && (
                    <div className="absolute left-0 sm:left-auto right-0 mt-1.5 z-30 w-full sm:w-72 bg-white border border-[#bfdbfe] rounded-xl shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100">
                      {candidateIrregularSubjects.map((sub) => {
                        const checked = selectedIrregSubjectIds.includes(sub.id);
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => toggleIrregSubject(sub.id)}
                            className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 ${
                              checked ? 'bg-[#eff6ff] text-[#1e3a8a] font-semibold' : 'hover:bg-slate-50'
                            }`}
                          >
                            <span className="truncate">
                              {sub.code} - {sub.name}
                            </span>
                            {checked && <Check className="w-3.5 h-3.5 text-[#2563eb] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={
                    !canEdit ||
                    saving ||
                    !searchedStuFilter ||
                    checkedStudentIds.length === 0 ||
                    selectedIrregSubjectIds.length === 0
                  }
                  onClick={handleAssignIrregularSubjects}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] hover:opacity-95 disabled:opacity-45 rounded-lg whitespace-nowrap flex-1 sm:flex-none"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('Assign Subjects', 'বিষয় যুক্ত করুন')}</span>
                </button>
                <button
                  type="button"
                  disabled={!canEdit || saving || !searchedStuFilter || checkedStudentIds.length === 0}
                  onClick={handleUnassignIrregularSubjects}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 disabled:opacity-45 rounded-lg whitespace-nowrap flex-1 sm:flex-none"
                >
                  <UserMinus className="w-3.5 h-3.5" />
                  <span>{tx('Unassign Subjects', 'বিষয় বাতিল')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCheckedStudentIds([]);
                    setSelectedIrregSubjectIds([]);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>{tx('Clear', 'পরিষ্কার')}</span>
                </button>
              </div>
            </div>

            {!searchedStuFilter || filteredIrregularAssignments.length === 0 ? (
              <div className="py-10 px-4 text-center">
                <p className="text-xs font-semibold text-slate-700">
                  {tx('No Data Found', 'কোনো তথ্য পাওয়া যায়নি')}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {tx('There are no records to display.', 'প্রদর্শনের জন্য কোনো তথ্য নেই।')}
                </p>
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200">
                  <div className="px-4 py-2.5 bg-[#eff6ff] flex items-center justify-between text-xs font-semibold text-[#0f172a]">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={
                          filteredIrregularAssignments.length > 0 &&
                          checkedStudentIds.length === filteredIrregularAssignments.length
                        }
                        onChange={() =>
                          setCheckedStudentIds(
                            checkedStudentIds.length === filteredIrregularAssignments.length
                              ? []
                              : filteredIrregularAssignments.map((a) => a.studentId)
                          )
                        }
                        className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
                      />
                      <span>{tx('Select All Students', 'সকল শিক্ষার্থী নির্বাচন')}</span>
                    </label>
                    <span className="font-mono tabular-nums text-[11px] text-[#1e40af]">
                      {checkedStudentIds.length}/{filteredIrregularAssignments.length}
                    </span>
                  </div>
                  {filteredIrregularAssignments.map((row) => {
                    const checked = checkedStudentIds.includes(row.studentId);
                    return (
                      <div key={row.id} className="p-3.5 flex items-start gap-3 text-xs">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setCheckedStudentIds((prev) =>
                              prev.includes(row.studentId)
                                ? prev.filter((id) => id !== row.studentId)
                                : [...prev, row.studentId]
                            )
                          }
                          className="w-4 h-4 mt-0.5 rounded border-slate-300 accent-[#2563eb] shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-medium text-slate-900">{row.studentName}</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-700">
                              {tx('Roll', 'রোল')}: {row.roll}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500">
                            {row.studentCode}
                          </div>
                          <div className="text-[11px] text-slate-700">{row.subjectLabels.join(', ')}</div>
                        </div>
                        <button
                          type="button"
                          disabled={!canEdit || saving}
                          onClick={() => handleRemoveSingleIrregularStudent(row.studentId)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-md shrink-0"
                          aria-label="Remove irregular student"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#eff6ff] border-b border-[#dbeafe] text-[#0f172a] font-semibold">
                        <th className="py-3 px-4 w-10">
                          <input
                            type="checkbox"
                            checked={
                              filteredIrregularAssignments.length > 0 &&
                              checkedStudentIds.length === filteredIrregularAssignments.length
                            }
                            onChange={() =>
                              setCheckedStudentIds(
                                checkedStudentIds.length === filteredIrregularAssignments.length
                                  ? []
                                  : filteredIrregularAssignments.map((a) => a.studentId)
                              )
                            }
                            className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
                          />
                        </th>
                        <th className="py-3 px-4">{tx('Roll', 'রোল')}</th>
                        <th className="py-3 px-4">{tx('Student ID', 'শিক্ষার্থী আইডি')}</th>
                        <th className="py-3 px-4">{tx('Student Name', 'শিক্ষার্থীর নাম')}</th>
                        <th className="py-3 px-4">{tx('Assigned Subjects', 'নির্ধারিত বিষয়সমূহ')}</th>
                        <th className="py-3 px-4 text-right">{tx('Action', 'অ্যাকশন')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredIrregularAssignments.map((row) => {
                        const checked = checkedStudentIds.includes(row.studentId);
                        return (
                          <tr key={row.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setCheckedStudentIds((prev) =>
                                    prev.includes(row.studentId)
                                      ? prev.filter((id) => id !== row.studentId)
                                      : [...prev, row.studentId]
                                  )
                                }
                                className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
                              />
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums font-semibold">{row.roll}</td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                              {row.studentCode}
                            </td>
                            <td className="py-2.5 px-4 font-medium text-slate-900">{row.studentName}</td>
                            <td className="py-2.5 px-4 text-slate-700">{row.subjectLabels.join(', ')}</td>
                            <td className="py-2.5 px-4 text-right">
                              <button
                                type="button"
                                disabled={!canEdit || saving}
                                onClick={() => handleRemoveSingleIrregularStudent(row.studentId)}
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-md"
                                aria-label="Remove irregular student"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-hidden shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] bg-[#f8fafc]">
              <div className="inline-flex items-center px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white text-xs font-bold">
                {tx('Irregular Students', 'অনিয়মিত শিক্ষার্থীবৃন্দ')}
              </div>
            </div>
            <div className="md:hidden divide-y divide-slate-200">
              {filteredIrregularAssignments.map((a) => (
                <div key={a.id} className="p-3.5 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-medium text-slate-900">{a.studentName}</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-700">
                      {tx('Roll', 'রোল')}: {a.roll}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500">{a.studentCode}</div>
                  <div className="text-[11px] text-slate-700">{a.subjectLabels.join(', ')}</div>
                </div>
              ))}
              {filteredIrregularAssignments.length === 0 && (
                <div className="py-8 px-4 text-center text-xs text-slate-500">
                  {tx('No irregular students recorded.', 'কোনো অনিয়মিত শিক্ষার্থী নেই।')}
                </div>
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#eff6ff] border-b border-[#dbeafe] text-[#0f172a] font-semibold">
                    <th className="py-2.5 px-4">{tx('Roll', 'রোল')}</th>
                    <th className="py-2.5 px-4">{tx('Student ID', 'আইডি')}</th>
                    <th className="py-2.5 px-4">{tx('Student Name', 'নাম')}</th>
                    <th className="py-2.5 px-4">{tx('Subjects', 'বিষয়সমূহ')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredIrregularAssignments.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono tabular-nums font-semibold">{a.roll}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">{a.studentCode}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{a.studentName}</td>
                      <td className="py-2.5 px-4 text-slate-700">{a.subjectLabels.join(', ')}</td>
                    </tr>
                  ))}
                  {filteredIrregularAssignments.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-500">
                        {tx('No irregular students recorded.', 'কোনো অনিয়মিত শিক্ষার্থী নেই।')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* =================================================================== */}
      {/* MODALS: Copy Configuration & Delete Subject Confirmation            */}
      {/* =================================================================== */}
      {copyModalOpen && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-3 sm:p-4">
          <div className="ip-anim-modal bg-white border border-[#bfdbfe] rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto shadow-xl">
            <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {tx('Copy Subject Configuration', 'বিষয় কনফিগারেশন কপি করুন')}
              </h3>
              <button
                type="button"
                onClick={() => setCopyModalOpen(false)}
                className="text-white/80 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCopyConfiguration} className="p-4 sm:p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tx('Target Academic Year', 'লক্ষ্য একাডেমিক বছর')}
                </label>
                <select
                  value={copyTargetYear}
                  onChange={(e) => setCopyTargetYear(e.target.value)}
                  className="w-full h-10 px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white"
                >
                  {masterConfig.academicYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tx('Target Department', 'লক্ষ্য ডিপার্টমেন্ট')}
                </label>
                <select
                  value={copyTargetDept}
                  onChange={(e) => setCopyTargetDept(e.target.value)}
                  className="w-full h-10 px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white"
                >
                  {masterConfig.departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tx('Target Class', 'লক্ষ্য শ্রেণি')}
                </label>
                <select
                  value={copyTargetClass}
                  onChange={(e) => setCopyTargetClass(e.target.value)}
                  className="w-full h-10 px-3 text-xs border border-[#bfdbfe] rounded-lg bg-white"
                >
                  {masterConfig.classes.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCopyModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  {tx('Cancel', 'বাতিল')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                >
                  {tx('Copy Configuration', 'কপি সম্পন্ন করুন')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDeleteSubject && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-3 sm:p-4">
          <div className="ip-anim-modal bg-white border border-slate-200 rounded-2xl max-w-sm w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              {tx('Delete Subject', 'বিষয় মুছে ফেলুন')}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {tx(
                `Remove "${confirmDeleteSubject.code} - ${confirmDeleteSubject.name}" from Current Subjects?`,
                `"${confirmDeleteSubject.code} - ${confirmDeleteSubject.name}" বিষয়টি বর্তমান তালিকা থেকে মুছে ফেলবেন?`
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteSubject(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                {tx('Cancel', 'বাতিল')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleDeleteCurrentSubject}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
              >
                {tx('Delete', 'মুছে ফেলুন')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
