import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import { saveAcademicConfig } from '../services/portalService';
import type {
  AcademicMasterPayload,
  ClassMappingRow,
  ClassMappingsPayload,
} from '../types/portal';

interface ClassMappingSettingsProps {
  instituteId: string;
  currentUid: string;
  canEdit?: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload;
  onMasterUpdated: (next: AcademicMasterPayload) => void;
  onMappingsUpdated: (next: ClassMappingsPayload) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

type DropdownField = 'department' | 'className' | 'shift' | 'sections' | 'groups';

interface UniqueClassSerialItem {
  key: string;
  department: string;
  className: string;
  serial: number;
}

export const ClassMappingSettings: React.FC<ClassMappingSettingsProps> = ({
  instituteId,
  currentUid,
  canEdit = true,
  masterConfig,
  mappingsConfig,
  onMasterUpdated,
  onMappingsUpdated,
  onToast,
}) => {
  const { tx } = useLanguage();
  const [saving, setSaving] = useState(false);

  // Card 1: Department Mapping Form State
  const [selDept, setSelDept] = useState<string>('');
  const [selClass, setSelClass] = useState<string>('');
  const [selShift, setSelShift] = useState<string>('');
  const [selSections, setSelSections] = useState<string[]>([]);
  const [selGroups, setSelGroups] = useState<string[]>([]);

  // Custom Popover State
  const [openDropdown, setOpenDropdown] = useState<DropdownField | null>(null);
  const [addingInlineFor, setAddingInlineFor] = useState<DropdownField | null>(null);
  const [inlineNewVal, setInlineNewVal] = useState('');
  const formGridRef = useRef<HTMLDivElement | null>(null);

  // Card 2: Class Serial State
  const [checkedSerialKeys, setCheckedSerialKeys] = useState<string[]>([]);
  const [serialDrafts, setSerialDrafts] = useState<Record<string, number>>({});

  // Card 3: Class Details Map State
  const [checkedDetailIds, setCheckedDetailIds] = useState<string[]>([]);
  const [bulkAction, setBulkAction] = useState<'enable' | 'disable' | 'delete'>('enable');

  // Modals: View/Edit Groups & Delete Confirmation
  const [groupsModalRow, setGroupsModalRow] = useState<ClassMappingRow | null>(null);
  const [groupsDraft, setGroupsDraft] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<
    | { kind: 'single'; row: ClassMappingRow }
    | { kind: 'bulk'; ids: string[] }
    | null
  >(null);

  useEffect(() => {
    const onDocMouseDown = (event: MouseEvent) => {
      if (formGridRef.current && !formGridRef.current.contains(event.target as Node)) {
        setOpenDropdown(null);
        setAddingInlineFor(null);
        setInlineNewVal('');
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  // Derive unique (department, className) rows for Card 2 ("Class Serial")
  const uniqueClassPairs = useMemo<UniqueClassSerialItem[]>(() => {
    const map = new Map<string, UniqueClassSerialItem>();
    for (const row of mappingsConfig.rows) {
      const key = `${row.department}::${row.className}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          department: row.department,
          className: row.className,
          serial: Number.isFinite(row.serial) ? row.serial : 0,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.serial - b.serial);
  }, [mappingsConfig.rows]);

  // Sync serial drafts whenever mappings change
  useEffect(() => {
    const nextDrafts: Record<string, number> = {};
    for (const pair of uniqueClassPairs) {
      nextDrafts[pair.key] = pair.serial;
    }
    setSerialDrafts(nextDrafts);
    setCheckedSerialKeys((prev) => prev.filter((k) => nextDrafts[k] !== undefined));
  }, [uniqueClassPairs]);

  // Sync checked detail IDs when rows change
  useEffect(() => {
    const validIds = new Set(mappingsConfig.rows.map((r) => r.id));
    setCheckedDetailIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [mappingsConfig.rows]);

  const sortedDetailRows = useMemo(
    () => [...mappingsConfig.rows].sort((a, b) => a.serial - b.serial),
    [mappingsConfig.rows]
  );

  // Master option list helpers
  const optionsForField = (field: DropdownField): string[] => {
    switch (field) {
      case 'department':
        return masterConfig.departments;
      case 'className':
        return masterConfig.classes;
      case 'shift':
        return masterConfig.shifts;
      case 'sections':
        return masterConfig.sections;
      case 'groups':
        return masterConfig.groups;
    }
  };

  const masterKeyForField = (
    field: DropdownField
  ): 'departments' | 'classes' | 'shifts' | 'sections' | 'groups' => {
    switch (field) {
      case 'department':
        return 'departments';
      case 'className':
        return 'classes';
      case 'shift':
        return 'shifts';
      case 'sections':
        return 'sections';
      case 'groups':
        return 'groups';
    }
  };

  const handleSelectOption = (field: DropdownField, value: string) => {
    if (field === 'department') {
      setSelDept(value);
      setOpenDropdown(null);
    } else if (field === 'className') {
      setSelClass(value);
      setOpenDropdown(null);
    } else if (field === 'shift') {
      setSelShift(value);
      setOpenDropdown(null);
    } else if (field === 'sections') {
      setSelSections((prev) =>
        prev.includes(value) ? prev.filter((x) => x !== value) : [...prev, value]
      );
    } else if (field === 'groups') {
      setSelGroups((prev) =>
        prev.includes(value) ? prev.filter((x) => x !== value) : [...prev, value]
      );
    }
  };

  const handleCreateInlineOption = async (field: DropdownField) => {
    if (!canEdit) return;
    const trimmed = inlineNewVal.trim();
    if (!trimmed) return;

    const existingList = optionsForField(field);
    const existingMatch = existingList.find(
      (item) => item.toLowerCase() === trimmed.toLowerCase()
    );

    if (existingMatch) {
      handleSelectOption(field, existingMatch);
      setAddingInlineFor(null);
      setInlineNewVal('');
      if (field !== 'sections' && field !== 'groups') {
        setOpenDropdown(null);
      }
      return;
    }

    const mKey = masterKeyForField(field);
    const updatedMaster: AcademicMasterPayload = {
      ...masterConfig,
      [mKey]: [...masterConfig[mKey], trimmed],
    };

    setSaving(true);
    try {
      await saveAcademicConfig(instituteId, 'master', currentUid, updatedMaster);
      onMasterUpdated(updatedMaster);
      if (field === 'department') setSelDept(trimmed);
      else if (field === 'className') setSelClass(trimmed);
      else if (field === 'shift') setSelShift(trimmed);
      else if (field === 'sections') setSelSections((prev) => [...prev, trimmed]);
      else if (field === 'groups') setSelGroups((prev) => [...prev, trimmed]);

      setAddingInlineFor(null);
      setInlineNewVal('');
      if (field !== 'sections' && field !== 'groups') {
        setOpenDropdown(null);
      }
      onToast(
        'success',
        tx(`Added "${trimmed}" successfully.`, `"${trimmed}" সফলভাবে যোগ করা হয়েছে।`)
      );
    } catch (err) {
      onToast(
        'error',
        err instanceof Error
          ? err.message
          : tx('Failed to add option.', 'নতুন অপশন যোগ করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  // Card 1 Submit Handler (matches reference logic: 1 row per selected section, checks duplicates)
  const handleDepartmentMappingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;

    if (!selDept) {
      onToast('error', tx('Select a Department.', 'অনুগ্রহ করে একটি ডিপার্টমেন্ট নির্বাচন করুন।'));
      return;
    }
    if (!selClass) {
      onToast('error', tx('Select a Class.', 'অনুগ্রহ করে একটি শ্রেণি নির্বাচন করুন।'));
      return;
    }
    if (!selShift) {
      onToast('error', tx('Select a Shift.', 'অনুগ্রহ করে একটি শিফট নির্বাচন করুন।'));
      return;
    }
    if (selSections.length === 0) {
      onToast(
        'error',
        tx('Select at least one Section.', 'কমপক্ষে একটি শাখা (Section) নির্বাচন করুন।')
      );
      return;
    }

    const chosenGroups = selGroups.length > 0 ? [...selGroups] : ['Common'];
    const activeYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';
    const defaultSession = masterConfig.sessions[0] || 'N/A';

    // Reuse existing serial for this (department, className) if it already exists
    const existingClassPair = mappingsConfig.rows.find(
      (r) => r.department === selDept && r.className === selClass
    );
    const maxSerial = mappingsConfig.rows.reduce(
      (max, r) => (r.serial > max ? r.serial : max),
      0
    );
    const assignedSerial = existingClassPair ? existingClassPair.serial : maxSerial + 1;

    const rowsToAdd: ClassMappingRow[] = [];
    let duplicateCount = 0;

    selSections.forEach((sec, idx) => {
      const exists = mappingsConfig.rows.some(
        (r) =>
          r.department === selDept &&
          r.className === selClass &&
          r.shift === selShift &&
          r.sections.includes(sec)
      );
      if (exists) {
        duplicateCount += 1;
        return;
      }
      rowsToAdd.push({
        id: `map_${Date.now()}_${idx}`,
        academicYear: activeYear,
        session: defaultSession,
        department: selDept,
        className: selClass,
        shift: selShift,
        sections: [sec],
        groups: chosenGroups,
        serial: assignedSerial,
        active: true,
      });
    });

    if (rowsToAdd.length === 0) {
      onToast(
        'error',
        tx('Already exists in Class Details Map.', 'এই ম্যাপিংটি ইতোমধ্যেই তালিকায় রয়েছে।')
      );
      return;
    }

    const updatedPayload: ClassMappingsPayload = {
      rows: [...mappingsConfig.rows, ...rowsToAdd].sort((a, b) => a.serial - b.serial),
    };

    setSaving(true);
    try {
      await saveAcademicConfig(instituteId, 'mappings', currentUid, updatedPayload);
      onMappingsUpdated(updatedPayload);
      setSelDept('');
      setSelClass('');
      setSelShift('');
      setSelSections([]);
      setSelGroups([]);
      setOpenDropdown(null);

      if (duplicateCount > 0) {
        onToast(
          'success',
          tx(
            `${rowsToAdd.length} added, ${duplicateCount} already existed.`,
            `${rowsToAdd.length}টি যোগ হয়েছে, ${duplicateCount}টি আগে থেকেই ছিল।`
          )
        );
      } else {
        onToast(
          'success',
          tx(
            `${rowsToAdd.length} added to Class Details Map.`,
            `ক্লাস বিস্তারিত ম্যাপিংয়ে ${rowsToAdd.length}টি যুক্ত হয়েছে।`
          )
        );
      }
    } catch (err) {
      onToast(
        'error',
        err instanceof Error
          ? err.message
          : tx('Failed to save mapping.', 'ম্যাপিং সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  // Card 2: Class Serial Handlers
  const allSerialChecked =
    uniqueClassPairs.length > 0 && checkedSerialKeys.length === uniqueClassPairs.length;

  const toggleAllSerial = () => {
    if (allSerialChecked) {
      setCheckedSerialKeys([]);
    } else {
      setCheckedSerialKeys(uniqueClassPairs.map((p) => p.key));
    }
  };

  const toggleSerialRow = (key: string) => {
    setCheckedSerialKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleUpdateSerial = async () => {
    if (!canEdit || checkedSerialKeys.length === 0) return;
    const checkedSet = new Set(checkedSerialKeys);
    const updatedRows = mappingsConfig.rows
      .map((row) => {
        const key = `${row.department}::${row.className}`;
        if (!checkedSet.has(key)) return row;
        const raw = Number(serialDrafts[key]);
        const safeSerial = Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : row.serial;
        return { ...row, serial: safeSerial };
      })
      .sort((a, b) => a.serial - b.serial);

    const updatedPayload: ClassMappingsPayload = { rows: updatedRows };
    setSaving(true);
    try {
      await saveAcademicConfig(instituteId, 'mappings', currentUid, updatedPayload);
      onMappingsUpdated(updatedPayload);
      setCheckedSerialKeys([]);
      onToast(
        'success',
        tx('Class serial updated successfully.', 'শ্রেণির সিরিয়াল সফলভাবে আপডেট হয়েছে।')
      );
    } catch (err) {
      onToast(
        'error',
        err instanceof Error
          ? err.message
          : tx('Failed to update serial.', 'সিরিয়াল আপডেট করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  // Card 3: Class Details Map Handlers
  const allDetailsChecked =
    sortedDetailRows.length > 0 && checkedDetailIds.length === sortedDetailRows.length;

  const toggleAllDetails = () => {
    if (allDetailsChecked) {
      setCheckedDetailIds([]);
    } else {
      setCheckedDetailIds(sortedDetailRows.map((r) => r.id));
    }
  };

  const toggleDetailRow = (id: string) => {
    setCheckedDetailIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const persistRows = async (nextRows: ClassMappingRow[], successMsg: string) => {
    const updatedPayload: ClassMappingsPayload = {
      rows: [...nextRows].sort((a, b) => a.serial - b.serial),
    };
    setSaving(true);
    try {
      await saveAcademicConfig(instituteId, 'mappings', currentUid, updatedPayload);
      onMappingsUpdated(updatedPayload);
      onToast('success', successMsg);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error
          ? err.message
          : tx('Operation failed.', 'কার্যক্রমটি সম্পন্ন করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSetRowActive = async (row: ClassMappingRow, nextActive: boolean) => {
    if (!canEdit || row.active === nextActive) return;
    const nextRows = mappingsConfig.rows.map((r) =>
      r.id === row.id ? { ...r, active: nextActive } : r
    );
    await persistRows(
      nextRows,
      nextActive
        ? tx('Mapping enabled.', 'ম্যাপিং সক্রিয় করা হয়েছে।')
        : tx('Mapping disabled.', 'ম্যাপিং নিষ্ক্রিয় করা হয়েছে।')
    );
  };

  const handleApplyBulk = async () => {
    if (!canEdit || checkedDetailIds.length === 0) return;
    if (bulkAction === 'delete') {
      setConfirmDelete({ kind: 'bulk', ids: [...checkedDetailIds] });
      return;
    }
    const targetActive = bulkAction === 'enable';
    const selectedSet = new Set(checkedDetailIds);
    const nextRows = mappingsConfig.rows.map((r) =>
      selectedSet.has(r.id) ? { ...r, active: targetActive } : r
    );
    await persistRows(
      nextRows,
      targetActive
        ? tx(
            `${checkedDetailIds.length} mapping row(s) enabled.`,
            `${checkedDetailIds.length}টি ম্যাপিং সক্রিয় করা হয়েছে।`
          )
        : tx(
            `${checkedDetailIds.length} mapping row(s) disabled.`,
            `${checkedDetailIds.length}টি ম্যাপিং নিষ্ক্রিয় করা হয়েছে।`
          )
    );
    setCheckedDetailIds([]);
  };

  const handleConfirmDeleteExecute = async () => {
    if (!canEdit || !confirmDelete) return;
    if (confirmDelete.kind === 'single') {
      const nextRows = mappingsConfig.rows.filter((r) => r.id !== confirmDelete.row.id);
      setConfirmDelete(null);
      await persistRows(nextRows, tx('Deleted mapping row.', 'ম্যাপিং সারি মুছে ফেলা হয়েছে।'));
    } else {
      const delSet = new Set(confirmDelete.ids);
      const nextRows = mappingsConfig.rows.filter((r) => !delSet.has(r.id));
      setConfirmDelete(null);
      setCheckedDetailIds([]);
      await persistRows(
        nextRows,
        tx(
          `${delSet.size} mapping row(s) deleted.`,
          `${delSet.size}টি ম্যাপিং সারি মুছে ফেলা হয়েছে।`
        )
      );
    }
  };

  const openGroupsModal = (row: ClassMappingRow) => {
    setGroupsModalRow(row);
    setGroupsDraft([...row.groups]);
  };

  const toggleGroupInModal = (grp: string) => {
    setGroupsDraft((prev) =>
      prev.includes(grp) ? prev.filter((g) => g !== grp) : [...prev, grp]
    );
  };

  const handleSaveGroupsModal = async () => {
    if (!canEdit || !groupsModalRow) return;
    const finalGroups = groupsDraft.length > 0 ? groupsDraft : ['Common'];
    const nextRows = mappingsConfig.rows.map((r) =>
      r.id === groupsModalRow.id ? { ...r, groups: finalGroups } : r
    );
    setGroupsModalRow(null);
    await persistRows(nextRows, tx('Updated class groups.', 'শ্রেণির গ্রুপ আপডেট হয়েছে।'));
  };

  const renderDropdownField = (
    field: DropdownField,
    labelEn: string,
    labelBn: string,
    placeholderEn: string,
    placeholderBn: string,
    isMulti: boolean,
    displayValue: string
  ) => {
    const isOpen = openDropdown === field;
    const options = optionsForField(field);
    const activeValues =
      field === 'department'
        ? selDept
          ? [selDept]
          : []
        : field === 'className'
          ? selClass
            ? [selClass]
            : []
          : field === 'shift'
            ? selShift
              ? [selShift]
              : []
            : field === 'sections'
              ? selSections
              : selGroups;

    return (
      <div className="relative">
        <label className="block text-xs font-semibold text-[#0f172a] mb-1.5">
          {tx(labelEn, labelBn)}
        </label>
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => {
            setOpenDropdown(isOpen ? null : field);
            setAddingInlineFor(null);
            setInlineNewVal('');
          }}
          className={`w-full min-h-[42px] px-3 py-2 text-left text-xs rounded-lg border bg-white flex items-center justify-between gap-2 transition-colors ${
            isOpen
              ? 'border-[#2563eb] ring-2 ring-[#2563eb]/15'
              : 'border-[#bfdbfe] hover:border-[#2563eb]'
          } ${!canEdit ? 'opacity-65 cursor-not-allowed bg-slate-50' : ''}`}
        >
          <span className={`truncate ${displayValue ? 'text-[#0f172a] font-medium' : 'text-slate-400'}`}>
            {displayValue || tx(placeholderEn, placeholderBn)}
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[#2563eb] shrink-0 transition-transform ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {isOpen && (
          <div className="ip-anim-dropdown absolute left-0 right-0 mt-1.5 z-30 bg-white border border-[#bfdbfe] rounded-xl shadow-lg overflow-hidden">
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
              {options.map((opt) => {
                const selected = activeValues.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => handleSelectOption(field, opt)}
                    className={`w-full px-3.5 py-2.5 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                      selected
                        ? 'bg-[#eff6ff] text-[#1e3a8a] font-semibold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{opt}</span>
                    {isMulti ? (
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          selected
                            ? 'bg-[#2563eb] border-[#2563eb] text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {selected && <Check className="w-3 h-3" />}
                      </span>
                    ) : (
                      selected && <Check className="w-3.5 h-3.5 text-[#2563eb] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            {canEdit && (
              <div className="border-t border-[#dbeafe] bg-[#f8fafc] p-2">
                {addingInlineFor === field ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={inlineNewVal}
                      onChange={(e) => setInlineNewVal(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCreateInlineOption(field);
                        }
                      }}
                      autoFocus
                      placeholder={tx('Type name...', 'নাম লিখুন...')}
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-[#bfdbfe] rounded-md bg-white focus:outline-none focus:border-[#2563eb]"
                    />
                    <button
                      type="button"
                      disabled={saving || !inlineNewVal.trim()}
                      onClick={() => handleCreateInlineOption(field)}
                      className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-md whitespace-nowrap"
                    >
                      {tx('Add', 'যোগ')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAddingInlineFor(field);
                      setInlineNewVal('');
                    }}
                    className="w-full px-2 py-1.5 text-xs font-semibold text-[#2563eb] hover:bg-[#eff6ff] rounded-md flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{tx('Add new', 'নতুন যোগ করুন')}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {!canEdit && (
        <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900">
          {tx(
            'You have read-only access to Class Setup Mapping.',
            'এই পাতায় আপনার শুধুমাত্র দেখার অনুমতি রয়েছে।'
          )}
        </div>
      )}

      {/* Card 1: Department Mapping */}
      <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-visible shadow-xs">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] bg-gradient-to-r from-[#1e40af] to-[#2563eb] rounded-t-xl flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">
            {tx('Department Mapping', 'ডিপার্টমেন্ট ম্যাপিং')}
          </h2>
        </div>

        <form onSubmit={handleDepartmentMappingSubmit} className="p-4 sm:p-5 space-y-4">
          <div
            ref={formGridRef}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4"
          >
            {renderDropdownField(
              'department',
              'Department',
              'ডিপার্টমেন্ট',
              'Create or Select Department',
              'ডিপার্টমেন্ট তৈরি বা নির্বাচন করুন',
              false,
              selDept
            )}
            {renderDropdownField(
              'className',
              'Class',
              'শ্রেণি',
              'Select a Class',
              'শ্রেণি নির্বাচন করুন',
              false,
              selClass
            )}
            {renderDropdownField(
              'shift',
              'Shift',
              'শিফট',
              'Select a Shift',
              'শিফট নির্বাচন করুন',
              false,
              selShift
            )}
            {renderDropdownField(
              'sections',
              'Section',
              'শাখা (Section)',
              'Select Sections',
              'শাখা নির্বাচন করুন',
              true,
              selSections.join(', ')
            )}
            {renderDropdownField(
              'groups',
              'Group',
              'গ্রুপ',
              'Select Groups',
              'গ্রুপ নির্বাচন করুন',
              true,
              selGroups.join(', ')
            )}
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={!canEdit || saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] hover:opacity-95 disabled:opacity-50 rounded-lg shadow-xs transition-opacity whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{saving ? tx('Submitting...', 'সংরক্ষণ হচ্ছে...') : tx('Submit', 'সাবমিট করুন')}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Card 2: Class Serial */}
      <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] flex flex-wrap items-center justify-between gap-3 bg-[#f8fafc]">
          <div className="inline-flex items-center px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white text-xs font-bold">
            {tx('Class Serial', 'শ্রেণির সিরিয়াল')}
          </div>

          <button
            type="button"
            disabled={!canEdit || saving || checkedSerialKeys.length === 0}
            onClick={handleUpdateSerial}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-opacity whitespace-nowrap shrink-0"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{tx('Update Serial', 'সিরিয়াল আপডেট করুন')}</span>
          </button>
        </div>

        {/* Mobile Cards for Class Serial */}
        <div className="md:hidden divide-y divide-slate-200">
          {uniqueClassPairs.length > 0 && (
            <div className="px-4 py-2.5 bg-[#eff6ff] border-b border-[#dbeafe] flex items-center gap-2.5 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={allSerialChecked}
                onChange={toggleAllSerial}
                disabled={!canEdit || uniqueClassPairs.length === 0}
                className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
              />
              <span>{tx('Select all classes', 'সব শ্রেণি নির্বাচন করুন')}</span>
            </div>
          )}
          {uniqueClassPairs.map((pair) => {
            const isChecked = checkedSerialKeys.includes(pair.key);
            const val = serialDrafts[pair.key] ?? pair.serial;
            return (
              <div
                key={`m-${pair.key}`}
                className={`p-3.5 flex items-center justify-between gap-3 ${isChecked ? 'bg-[#f0f7ff]' : ''}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleSerialRow(pair.key)}
                    disabled={!canEdit}
                    aria-label={`${pair.department} ${pair.className}`}
                    className="w-4 h-4 rounded border-slate-300 accent-[#2563eb] shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">{pair.className}</p>
                    <p className="text-[11px] text-slate-500 truncate">{pair.department}</p>
                  </div>
                </div>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={0}
                  value={val}
                  readOnly={!isChecked || !canEdit}
                  onChange={(e) => {
                    const nextVal = Number(e.target.value);
                    setSerialDrafts((prev) => ({
                      ...prev,
                      [pair.key]: Number.isFinite(nextVal) ? nextVal : 0,
                    }));
                  }}
                  className={`w-20 h-9 px-2.5 text-xs font-mono tabular-nums rounded-lg border shrink-0 focus:outline-none ${
                    isChecked && canEdit
                      ? 'bg-white border-[#2563eb] text-slate-900'
                      : 'bg-slate-100 border-slate-200 text-slate-500'
                  }`}
                />
              </div>
            );
          })}
          {uniqueClassPairs.length === 0 && (
            <div className="py-8 px-4 text-center text-xs text-slate-500">
              {tx(
                'No classes mapped yet. Add a mapping in Department Mapping above.',
                'এখনো কোনো শ্রেণি ম্যাপিং করা হয়নি। উপরের ডিপার্টমেন্ট ম্যাপিং ফর্ম থেকে যোগ করুন।'
              )}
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
                    checked={allSerialChecked}
                    onChange={toggleAllSerial}
                    disabled={!canEdit || uniqueClassPairs.length === 0}
                    aria-label={tx('Select all class serial rows', 'সব শ্রেণির সিরিয়াল নির্বাচন করুন')}
                    className="w-4 h-4 rounded border-slate-300 accent-[#2563eb] cursor-pointer"
                  />
                </th>
                <th className="py-3 px-4">{tx('Department', 'ডিপার্টমেন্ট')}</th>
                <th className="py-3 px-4">{tx('Class', 'শ্রেণি')}</th>
                <th className="py-3 px-4 w-40">{tx('Serial', 'সিরিয়াল')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {uniqueClassPairs.map((pair) => {
                const isChecked = checkedSerialKeys.includes(pair.key);
                const val = serialDrafts[pair.key] ?? pair.serial;
                return (
                  <tr
                    key={pair.key}
                    className={`transition-colors ${isChecked ? 'bg-[#f0f7ff]' : 'hover:bg-slate-50'}`}
                  >
                    <td className="py-2.5 px-4">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSerialRow(pair.key)}
                        disabled={!canEdit}
                        aria-label={`${pair.department} ${pair.className}`}
                        className="w-4 h-4 rounded border-slate-300 accent-[#2563eb] cursor-pointer"
                      />
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{pair.department}</td>
                    <td className="py-2.5 px-4 text-slate-800">{pair.className}</td>
                    <td className="py-2.5 px-4">
                      <input
                        type="text" inputMode="decimal" data-en-num="dec" lang="en"
                        min={0}
                        value={val}
                        readOnly={!isChecked || !canEdit}
                        onChange={(e) => {
                          const nextVal = Number(e.target.value);
                          setSerialDrafts((prev) => ({
                            ...prev,
                            [pair.key]: Number.isFinite(nextVal) ? nextVal : 0,
                          }));
                        }}
                        placeholder={tx('Serial', 'সিরিয়াল')}
                        className={`w-28 h-9 px-3 text-xs font-mono tabular-nums rounded-lg border transition-colors focus:outline-none ${
                          isChecked && canEdit
                            ? 'bg-white border-[#2563eb] text-slate-900'
                            : 'bg-slate-100 border-slate-200 text-slate-500 cursor-default'
                        }`}
                      />
                    </td>
                  </tr>
                );
              })}
              {uniqueClassPairs.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-500">
                    {tx(
                      'No classes mapped yet. Add a mapping in Department Mapping above.',
                      'এখনো কোনো শ্রেণি ম্যাপিং করা হয়নি। উপরের ডিপার্টমেন্ট ম্যাপিং ফর্ম থেকে যোগ করুন।'
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Card 3: Class Details Map */}
      <section className="bg-white border border-[#bfdbfe] rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#dbeafe] flex flex-wrap items-center justify-between gap-3 bg-[#f8fafc]">
          <div className="inline-flex items-center px-3.5 py-1.5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white text-xs font-bold">
            {tx('Class Details Map', 'শ্রেণি বিস্তারিত ম্যাপিং')}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkAction}
              onChange={(e) => setBulkAction(e.target.value as 'enable' | 'disable' | 'delete')}
              disabled={!canEdit || checkedDetailIds.length === 0}
              aria-label={tx('Bulk action selector', 'একত্রে পদক্ষেপ নির্বাচন')}
              className="h-9 px-3 text-xs font-medium border border-[#bfdbfe] rounded-lg bg-white text-slate-700 disabled:opacity-50"
            >
              <option value="enable">{tx('Enable Selected', 'সক্রিয় করুন')}</option>
              <option value="disable">{tx('Disable Selected', 'নিষ্ক্রিয় করুন')}</option>
              <option value="delete">{tx('Delete Selected', 'মুছে ফেলুন')}</option>
            </select>

            <button
              type="button"
              disabled={!canEdit || saving || checkedDetailIds.length === 0}
              onClick={handleApplyBulk}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-opacity whitespace-nowrap shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{tx('Apply', 'প্রয়োগ করুন')}</span>
            </button>
          </div>
        </div>

        {/* Mobile Cards for Class Details Map */}
        <div className="md:hidden divide-y divide-slate-200">
          {sortedDetailRows.length > 0 && (
            <div className="px-4 py-2.5 bg-[#eff6ff] border-b border-[#dbeafe] flex items-center gap-2.5 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={allDetailsChecked}
                onChange={toggleAllDetails}
                disabled={!canEdit || sortedDetailRows.length === 0}
                className="w-4 h-4 rounded border-slate-300 accent-[#2563eb]"
              />
              <span>{tx('Select all mappings', 'সব ম্যাপিং নির্বাচন করুন')}</span>
            </div>
          )}
          {sortedDetailRows.map((row) => {
            const isChecked = checkedDetailIds.includes(row.id);
            return (
              <div
                key={`md-${row.id}`}
                className={`p-3.5 space-y-2 ${!row.active ? 'bg-slate-50/80 text-slate-400' : isChecked ? 'bg-[#f0f7ff]' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleDetailRow(row.id)}
                      disabled={!canEdit}
                      className="w-4 h-4 mt-0.5 rounded border-slate-300 accent-[#2563eb] shrink-0"
                    />
                    <div className="min-w-0">
                      <p className={`text-xs font-semibold truncate ${row.active ? 'text-slate-900' : 'text-slate-400'}`}>
                        {row.className} · {row.sections.join(', ')}
                        {!row.active && (
                          <span className="ml-1.5 text-[11px] font-normal text-rose-600">
                            · {tx('Disabled', 'নিষ্ক্রিয়')}
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {row.department} · {row.shift} · {tx('Serial', 'সিরিয়াল')}: {row.serial}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {tx('Groups', 'গ্রুপ')}: {row.groups.join(', ')}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-1 pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => openGroupsModal(row)}
                    className="p-2 rounded-md text-blue-700 hover:bg-blue-50"
                    aria-label="View groups"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit || saving || !row.active}
                    onClick={() => handleSetRowActive(row, false)}
                    className="p-2 rounded-md text-amber-700 hover:bg-amber-50 disabled:opacity-35"
                    aria-label="Disable"
                  >
                    <Ban className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit || saving || row.active}
                    onClick={() => handleSetRowActive(row, true)}
                    className="p-2 rounded-md text-emerald-700 hover:bg-emerald-50 disabled:opacity-35"
                    aria-label="Enable"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit || saving}
                    onClick={() => setConfirmDelete({ kind: 'single', row })}
                    className="p-2 rounded-md text-rose-600 hover:bg-rose-50 disabled:opacity-35"
                    aria-label="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
          {sortedDetailRows.length === 0 && (
            <div className="py-10 px-4 text-center text-xs text-slate-500">
              {tx(
                'No class mapping entries found. Create combinations in Department Mapping.',
                'কোনো শ্রেণি ম্যাপিং পাওয়া যায়নি। ডিপার্টমেন্ট ম্যাপিং থেকে নতুন শ্রেণি যুক্ত করুন।'
              )}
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
                    checked={allDetailsChecked}
                    onChange={toggleAllDetails}
                    disabled={!canEdit || sortedDetailRows.length === 0}
                    aria-label={tx('Select all class detail rows', 'সব বিস্তারিত সারি নির্বাচন করুন')}
                    className="w-4 h-4 rounded border-slate-300 accent-[#2563eb] cursor-pointer"
                  />
                </th>
                <th className="py-3 px-4">{tx('Department', 'ডিপার্টমেন্ট')}</th>
                <th className="py-3 px-4">{tx('Class', 'শ্রেণি')}</th>
                <th className="py-3 px-4">{tx('Shift', 'শিফট')}</th>
                <th className="py-3 px-4">{tx('Section', 'শাখা')}</th>
                <th className="py-3 px-4">{tx('Groups', 'গ্রুপসমূহ')}</th>
                <th className="py-3 px-4 text-center">{tx('Serial', 'সিরিয়াল')}</th>
                <th className="py-3 px-4 text-right">{tx('Action', 'অ্যাকশন')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {sortedDetailRows.map((row) => {
                const isChecked = checkedDetailIds.includes(row.id);
                return (
                  <tr
                    key={row.id}
                    className={`transition-colors ${
                      !row.active
                        ? 'bg-slate-50/80 text-slate-400'
                        : isChecked
                          ? 'bg-[#f0f7ff]'
                          : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleDetailRow(row.id)}
                        disabled={!canEdit}
                        aria-label={`${row.department} ${row.className} ${row.sections.join(', ')}`}
                        className="w-4 h-4 rounded border-slate-300 accent-[#2563eb] cursor-pointer"
                      />
                    </td>
                    <td className="py-3 px-4 font-semibold">
                      <span className={row.active ? 'text-slate-900' : 'text-slate-400'}>
                        {row.department}
                      </span>
                      {!row.active && (
                        <span className="ml-1.5 text-[11px] font-normal text-rose-600">
                          · {tx('Disabled', 'নিষ্ক্রিয়')}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">{row.className}</td>
                    <td className="py-3 px-4">{row.shift}</td>
                    <td className="py-3 px-4">{row.sections.join(', ')}</td>
                    <td className="py-3 px-4">{row.groups.join(', ')}</td>
                    <td className="py-3 px-4 text-center">
                      <span className="inline-block min-w-[36px] px-2 py-1 rounded-md bg-slate-100 border border-slate-200 font-mono tabular-nums text-slate-700">
                        {row.serial}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openGroupsModal(row)}
                          title={tx('View groups', 'গ্রুপ দেখুন ও সম্পাদনা করুন')}
                          aria-label="View groups"
                          className="p-1.5 rounded-md text-blue-700 hover:bg-blue-50 transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={!canEdit || saving || !row.active}
                          onClick={() => handleSetRowActive(row, false)}
                          title={tx('Disable', 'নিষ্ক্রিয় করুন')}
                          aria-label="Disable"
                          className="p-1.5 rounded-md text-amber-700 hover:bg-amber-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={!canEdit || saving || row.active}
                          onClick={() => handleSetRowActive(row, true)}
                          title={tx('Enable', 'সক্রিয় করুন')}
                          aria-label="Enable"
                          className="p-1.5 rounded-md text-emerald-700 hover:bg-emerald-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={!canEdit || saving}
                          onClick={() => setConfirmDelete({ kind: 'single', row })}
                          title={tx('Delete', 'মুছে ফেলুন')}
                          aria-label="Delete"
                          className="p-1.5 rounded-md text-rose-600 hover:bg-rose-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {sortedDetailRows.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    {tx(
                      'No class mapping entries found. Create combinations in Department Mapping.',
                      'কোনো শ্রেণি ম্যাপিং পাওয়া যায়নি। ডিপার্টমেন্ট ম্যাপিং থেকে নতুন শ্রেণি যুক্ত করুন।'
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* View / Edit Groups Modal */}
      {groupsModalRow && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-3 sm:p-4">
          <div className="ip-anim-modal bg-white border border-[#bfdbfe] rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto shadow-xl">
            <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {tx('Mapped Class Groups', 'ম্যাপ করা শ্রেণির গ্রুপসমূহ')}
              </h3>
              <button
                type="button"
                onClick={() => setGroupsModalRow(null)}
                className="text-white/80 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 sm:p-5 space-y-4">
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">{groupsModalRow.department}</span>
                <span>·</span>
                <span>{groupsModalRow.className}</span>
                <span>·</span>
                <span>{groupsModalRow.shift}</span>
                <span>·</span>
                <span>
                  {tx('Section', 'শাখা')}: {groupsModalRow.sections.join(', ')}
                </span>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  {tx('Assigned Groups', 'নির্ধারিত গ্রুপসমূহ')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {masterConfig.groups.map((grp) => {
                    const checked = groupsDraft.includes(grp);
                    return (
                      <button
                        key={grp}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => toggleGroupInModal(grp)}
                        className={`px-3 py-2 text-xs font-medium rounded-lg border flex items-center justify-between transition-colors ${
                          checked
                            ? 'bg-[#eff6ff] border-[#2563eb] text-[#1e3a8a] font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="truncate">{grp}</span>
                        {checked && <Check className="w-3.5 h-3.5 text-[#2563eb] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setGroupsModalRow(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  {tx('Close', 'বন্ধ করুন')}
                </button>
                {canEdit && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveGroupsModal}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                  >
                    {tx('Save Groups', 'গ্রুপ সংরক্ষণ করুন')}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-3 sm:p-4">
          <div className="ip-anim-modal bg-white border border-slate-200 rounded-2xl max-w-sm w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              {tx('Confirm Delete', 'মুছে ফেলা নিশ্চিত করুন')}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {confirmDelete.kind === 'single'
                ? tx(
                    `Delete mapping row: ${confirmDelete.row.department} / ${confirmDelete.row.className} / ${confirmDelete.row.shift} / ${confirmDelete.row.sections.join(', ')}?`,
                    `ম্যাপিং সারি মুছে ফেলবেন: ${confirmDelete.row.department} / ${confirmDelete.row.className} / ${confirmDelete.row.shift} / ${confirmDelete.row.sections.join(', ')}?`
                  )
                : tx(
                    `Delete ${confirmDelete.ids.length} selected mapping row(s)?`,
                    `নির্বাচিত ${confirmDelete.ids.length}টি ম্যাপিং সারি মুছে ফেলবেন?`
                  )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                {tx('Cancel', 'বাতিল')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmDeleteExecute}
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
