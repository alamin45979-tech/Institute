import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Columns2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  LayoutGrid,
  List,
  Loader2,
  Maximize2,
  Printer,
  Search,
  Share2,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { getExamResult, makeResultId, togglePublishExamResult } from '../services/examService';
import { useLanguage } from '../lib/i18n';
import {
  CONDUCT_OPTIONS,
  buildCombinedDisplayRows,
  buildTranscriptSerial,
  buildVerifyUrl,
  compressSignatureImage,
  computeCombinedOverallSummary,
  computePublicTranscriptToken,
  computeTranscriptVerificationCode,
  formatClassShiftLabel,
  formatDateLocalized,
  formatShortSubjectName,
  loadConductMap,
  loadTranscriptAssets,
  localizeExamTitle,
  localizeSubjectName,
  saveConductMap,
  saveTranscriptAssets,
  stripPaperSuffix,
  type ConductRating,
  type SubjectDisplayRow,
  type TranscriptAssets,
} from '../lib/transcriptUtils';
import {
  syncPublicTranscriptBatch,
  syncSinglePublicTranscript,
} from '../lib/publicTranscripts';
import {
  AcademicTranscriptSheet,
  type PreviousTermInfo,
  type TranscriptDisplayOptions,
} from './AcademicTranscriptSheet';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ExamResultDoc,
  ExamSetupPayload,
  ExamStudentTabulationRow,
  Institute,
  StudentRecord,
} from '../types/portal';

interface ExamReportsManagerProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload | null;
  examSetup: ExamSetupPayload;
  students?: StudentRecord[];
  onGoMarks: () => void;
  examTypeFilter?: 'Class Test' | 'semester' | 'all';
  defaultFocus?: 'tabulation' | 'marksheet';
}

const TRANSCRIPT_OPTS_KEY = 'ip_transcript_opts_v1';

const DEFAULT_TRANSCRIPT_OPTS: Omit<TranscriptDisplayOptions, 'customRemark'> = {
  template: 'classic',
  showGradeScale: true,
  showHighest: true,
  showChart: false,
  showWatermark: true,
  showPhoto: true,
  showVerification: true,
  showPromotion: true,
  showQr: true,
  showInWords: true,
  combinePapers: true,
  bwMode: false,
  bnDigits: false,
  showPrevComparison: true,
  transcriptLang: 'en',
};

function loadSavedTranscriptOpts(): Omit<TranscriptDisplayOptions, 'customRemark'> {
  try {
    const raw = window.localStorage.getItem(TRANSCRIPT_OPTS_KEY);
    if (!raw) return DEFAULT_TRANSCRIPT_OPTS;
    const parsed = JSON.parse(raw) as Partial<Omit<TranscriptDisplayOptions, 'customRemark'>>;
    return { ...DEFAULT_TRANSCRIPT_OPTS, ...parsed };
  } catch {
    return DEFAULT_TRANSCRIPT_OPTS;
  }
}

export const ExamReportsManager: React.FC<ExamReportsManagerProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  examSetup,
  students = [],
  onGoMarks,
  examTypeFilter = 'all',
  defaultFocus = 'tabulation',
}) => {
  const { tx, lang } = useLanguage();
  const isBnUi = lang === 'bn';
  const [reportView, setReportView] = useState<'tabulation' | 'marksheet'>(defaultFocus);

  useEffect(() => {
    setReportView(defaultFocus);
  }, [defaultFocus]);
  const examOptions = useMemo(() => {
    const pool = examSetup.exams;
    if (examTypeFilter === 'Class Test') {
      const filtered = pool.filter((e) => e.examType === 'Class Test');
      return filtered.length > 0 ? filtered : pool;
    }
    if (examTypeFilter === 'semester') {
      const filtered = pool.filter((e) => e.examType !== 'Class Test');
      return filtered.length > 0 ? filtered : pool;
    }
    return pool;
  }, [examSetup.exams, examTypeFilter]);

  const [selectedExamId, setSelectedExamId] = useState<string>(examOptions[0]?.id || '');

  useEffect(() => {
    if (examOptions.length > 0 && !examOptions.some((e) => e.id === selectedExamId)) {
      setSelectedExamId(examOptions[0].id);
    }
  }, [examOptions, selectedExamId]);

  const selectedExam = useMemo(
    () => examOptions.find((e) => e.id === selectedExamId) || examOptions[0] || null,
    [examOptions, selectedExamId]
  );

  const [department, setDepartment] = useState<string>(
    selectedExam && selectedExam.department !== 'All'
      ? selectedExam.department
      : masterConfig.departments[0] || 'School'
  );
  const [className, setClassName] = useState<string>(masterConfig.classes[0] || 'Six');
  const [shift, setShift] = useState<string>(masterConfig.shifts[0] || 'Day');
  const [section, setSection] = useState<string>(masterConfig.sections[0] || 'A');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (selectedExam && selectedExam.department !== 'All') {
      setDepartment(selectedExam.department);
    }
  }, [selectedExam]);

  const classOptions = useMemo(() => {
    const mapped = (mappingsConfig?.rows || [])
      .filter((r) => r.active && r.department === department)
      .map((r) => r.className);
    const unique = Array.from(new Set(mapped));
    return unique.length > 0 ? unique : masterConfig.classes;
  }, [mappingsConfig, department, masterConfig.classes]);

  useEffect(() => {
    if (classOptions.length > 0 && !classOptions.includes(className)) {
      setClassName(classOptions[0]);
    }
  }, [classOptions, className]);

  const [resultDoc, setResultDoc] = useState<ExamResultDoc | null>(null);
  const [loading, setLoading] = useState(false);
  const [updatingPublish, setUpdatingPublish] = useState(false);
  const [qrSyncProgress, setQrSyncProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [selectedStudentRow, setSelectedStudentRow] = useState<ExamStudentTabulationRow | null>(
    null
  );
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [resultLoadError, setResultLoadError] = useState(false);
  const [resultReloadNonce, setResultReloadNonce] = useState(0);
  const [transcriptOpts, setTranscriptOpts] = useState<Omit<TranscriptDisplayOptions, 'customRemark'>>(
    () => loadSavedTranscriptOpts()
  );
  const [customRemarksByStudent, setCustomRemarksByStudent] = useState<Record<string, string>>({});
  const [showCustomizeBar, setShowCustomizeBar] = useState(false);
  const [showPageDesignBar, setShowPageDesignBar] = useState(false);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [designTab, setDesignTab] = useState<'layout' | 'content' | 'signs'>('layout');
  const [marksheetViewMode, setMarksheetViewMode] = useState<'table' | 'cards' | 'split'>('table');
  const [splitStudentId, setSplitStudentId] = useState<string | null>(null);
  const [rollFrom, setRollFrom] = useState<string>('');
  const [rollTo, setRollTo] = useState<string>('');
  const [singlePrintRow, setSinglePrintRow] = useState<ExamStudentTabulationRow | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [singleRowPdfId, setSingleRowPdfId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'passed' | 'failed' | 'a-plus' | 'no-photo'>('all');
  const [gradeFilter, setGradeFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState<'roll' | 'merit' | 'total' | 'name'>('roll');
  const [tabCombinePapers, setTabCombinePapers] = useState(true);
  const [showTabSubjectsMobile, setShowTabSubjectsMobile] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [assets, setAssets] = useState<TranscriptAssets>(() => loadTranscriptAssets(institute.id));
  const [conductMap, setConductMap] = useState<Record<string, ConductRating>>({});
  const [prevTermDoc, setPrevTermDoc] = useState<ExamResultDoc | null>(null);
  const [bulkPrintMode, setBulkPrintMode] = useState(false);
  const [bulkPdfProgress, setBulkPdfProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [bulkCaptureRow, setBulkCaptureRow] = useState<ExamStudentTabulationRow | null>(null);
  const transcriptSheetRef = useRef<HTMLDivElement | null>(null);
  const bulkSheetRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const bulkCaptureDoneRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setSelectedIds(new Set());
    setStatusFilter('all');
    setGradeFilter('');
    setRollFrom('');
    setRollTo('');
    setSplitStudentId(null);
  }, [resultDoc?.resultId]);

  useEffect(() => {
    setAssets(loadTranscriptAssets(institute.id));
  }, [institute.id]);

  useEffect(() => {
    if (!resultDoc) {
      setConductMap({});
      return;
    }
    setConductMap(loadConductMap(institute.id, resultDoc.resultId));
  }, [institute.id, resultDoc]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TRANSCRIPT_OPTS_KEY, JSON.stringify(transcriptOpts));
    } catch {
      // Ignore storage errors
    }
  }, [transcriptOpts]);

  useEffect(() => {
    if (!bulkPrintMode) return;
    const handleAfterPrint = () => setBulkPrintMode(false);
    window.addEventListener('afterprint', handleAfterPrint);
    const safetyTimer = window.setTimeout(() => setBulkPrintMode(false), 15000);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      window.clearTimeout(safetyTimer);
    };
  }, [bulkPrintMode]);

  useEffect(() => {
    if (!singlePrintRow) return;
    const handleAfterPrint = () => setSinglePrintRow(null);
    window.addEventListener('afterprint', handleAfterPrint);
    const safetyTimer = window.setTimeout(() => setSinglePrintRow(null), 15000);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      window.clearTimeout(safetyTimer);
    };
  }, [singlePrintRow]);

  useEffect(() => {
    if (!bulkCaptureRow) return;
    const cb = bulkCaptureDoneRef.current;
    if (!cb) return;
    const raf = window.requestAnimationFrame(() => {
      window.setTimeout(() => cb(), 35);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [bulkCaptureRow]);

  useEffect(() => {
    if (!selectedExam || !resultDoc) {
      setPrevTermDoc(null);
      return;
    }
    let cancelled = false;
    const curStart = selectedExam.startDate || '';
    const curSerial = typeof selectedExam.serial === 'number' ? selectedExam.serial : null;
    const candidates = examSetup.exams
      .filter((ex) => {
        if (ex.id === selectedExam.id) return false;
        if (ex.academicYear && selectedExam.academicYear && ex.academicYear !== selectedExam.academicYear) {
          return false;
        }
        if (
          ex.department &&
          ex.department !== 'All' &&
          selectedExam.department !== 'All' &&
          ex.department !== selectedExam.department
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Prefer earlier exam closest to current exam
        const aEarlier =
          (curStart && a.endDate && a.endDate <= curStart) ||
          (curSerial !== null && typeof a.serial === 'number' && a.serial < curSerial);
        const bEarlier =
          (curStart && b.endDate && b.endDate <= curStart) ||
          (curSerial !== null && typeof b.serial === 'number' && b.serial < curSerial);
        if (aEarlier !== bEarlier) return aEarlier ? -1 : 1;
        const aDate = a.endDate || a.startDate || '';
        const bDate = b.endDate || b.startDate || '';
        if (aDate !== bDate) return bDate.localeCompare(aDate);
        return (b.serial || 0) - (a.serial || 0);
      })
      .slice(0, 4);

    (async () => {
      for (const cand of candidates) {
        try {
          const doc = await getExamResult(
            institute.id,
            makeResultId(cand.id, className, shift, section)
          );
          if (!cancelled && doc && doc.rows.length > 0) {
            setPrevTermDoc(doc);
            return;
          }
        } catch {
          // Ignore missing previous term documents
        }
      }
      if (!cancelled) setPrevTermDoc(null);
    })();

    return () => {
      cancelled = true;
    };
  }, [institute.id, selectedExam, resultDoc, examSetup.exams, className, shift, section]);

  const handleUploadAsset = async (key: keyof TranscriptAssets, file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await compressSignatureImage(file);
      const next: TranscriptAssets = { ...assets, [key]: dataUrl };
      setAssets(next);
      saveTranscriptAssets(institute.id, next);
      setFeedback({
        type: 'success',
        text: tx('Signature / seal image saved for this institute.', 'স্বাক্ষর / সিলের ছবি সংরক্ষণ করা হয়েছে।'),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Could not process image file.', 'ছবি প্রসেস করা যায়নি।'),
      });
    }
  };

  const handleRemoveAsset = (key: keyof TranscriptAssets) => {
    const next: TranscriptAssets = { ...assets };
    delete next[key];
    setAssets(next);
    saveTranscriptAssets(institute.id, next);
  };

  const handleConductChange = (studentId: string, value: ConductRating) => {
    if (!resultDoc) return;
    const next = { ...conductMap, [studentId]: value };
    if (!value) delete next[studentId];
    setConductMap(next);
    saveConductMap(institute.id, resultDoc.resultId, next);
  };

  const getPreviousTermForStudent = (studentId: string): PreviousTermInfo | null => {
    if (!prevTermDoc) return null;
    const match = prevTermDoc.rows.find((r) => r.studentId === studentId);
    if (!match) return null;
    return { examTitle: prevTermDoc.examTitle, row: match };
  };

  const studentLookup = useMemo(() => {
    const byId = new Map<string, StudentRecord>();
    const byCode = new Map<string, StudentRecord>();
    for (const stu of students) {
      byId.set(stu.id, stu);
      if (stu.studentCode) byCode.set(stu.studentCode.trim().toLowerCase(), stu);
    }
    return { byId, byCode };
  }, [students]);

  const selectedStudentRecord = useMemo(() => {
    if (!selectedStudentRow) return null;
    return (
      studentLookup.byId.get(selectedStudentRow.studentId) ||
      studentLookup.byCode.get(selectedStudentRow.studentCode.trim().toLowerCase()) ||
      null
    );
  }, [selectedStudentRow, studentLookup]);

  const waitForSheetImages = async (el: HTMLElement) => {
    const imgs = Array.from(el.querySelectorAll('img'));
    await Promise.all(
      imgs.map(async (img) => {
        if (!img.complete) {
          await new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
          });
        }
        if (typeof img.decode === 'function') {
          try {
            await img.decode();
          } catch {
            // Ignore decode issues on cross-origin or already-decoded images
          }
        }
      })
    );
  };

  const renderOffscreenSheetToCanvas = async (
    stuRow: ExamStudentTabulationRow,
    scale: number
  ): Promise<HTMLCanvasElement | null> => {
    await new Promise<void>((resolve) => {
      bulkCaptureDoneRef.current = resolve;
      setBulkCaptureRow(stuRow);
    });
    const el = bulkSheetRef.current;
    if (!el) return null;
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
    await waitForSheetImages(el);
    return html2canvas(el, {
      scale,
      width: 794,
      windowWidth: 1024,
      scrollX: 0,
      scrollY: 0,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
    });
  };

  const syncOnlineQrForRows = async (
    rowsToSync: ExamStudentTabulationRow[],
    silent = false
  ) => {
    if (!resultDoc || !canEdit || !currentUid || rowsToSync.length === 0) return;
    if (!silent) {
      if (qrSyncProgress) return;
      setFeedback(null);
      setQrSyncProgress({ current: 0, total: rowsToSync.length });
    }
    try {
      const studentById = new Map<string, StudentRecord>();
      for (const s of students) studentById.set(s.id, s);
      const res = await syncPublicTranscriptBatch({
        institute,
        resultDoc,
        rows: rowsToSync,
        studentById,
        gradeRules: examSetup.gradeRules,
        classOrder: masterConfig.classes,
        assets,
        conductMap,
        options: { ...transcriptOpts, customRemark: '' },
        updatedByUid: currentUid,
        onProgress: silent
          ? undefined
          : (done, total) => setQrSyncProgress({ current: done, total }),
      });
      if (!silent) {
        if (res.failed > 0 && res.synced === 0 && res.skipped === 0) {
          setFeedback({
            type: 'error',
            text: tx(
              'Could not sync online QR marksheets. Please check your internet connection.',
              'অনলাইন QR মার্কশিট সিঙ্ক করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করুন।'
            ),
          });
        } else {
          setFeedback({
            type: 'success',
            text: tx(
              `Online QR Ready! ${res.synced} updated, ${res.skipped} already up-to-date${res.failed ? `, ${res.failed} failed` : ''}.`,
              `অনলাইন QR প্রস্তুত! ${res.synced}টি আপডেট হয়েছে, ${res.skipped}টি আগে থেকেই হালনাগাদ${res.failed ? `, ${res.failed}টি ব্যর্থ` : ''}।`
            ),
          });
        }
      }
    } catch (err) {
      if (!silent) {
        setFeedback({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : tx('Failed to sync online QR marksheets.', 'অনলাইন QR মার্কশিট সিঙ্ক করা যায়নি।'),
        });
      }
    } finally {
      if (!silent) setQrSyncProgress(null);
    }
  };

  const exportSingleRowPdf = async (stuRow: ExamStudentTabulationRow, fromListButton = false) => {
    if (!resultDoc || bulkPdfProgress) return;
    if (fromListButton) setSingleRowPdfId(stuRow.studentId);
    else setDownloadingPdf(true);
    // Keep online QR snapshot in sync silently in background
    void syncOnlineQrForRows([stuRow], true);
    try {
      const canvas = await renderOffscreenSheetToCanvas(stuRow, 2);
      if (!canvas) {
        throw new Error(tx('Could not prepare A4 marksheet view.', 'A4 মার্কশীট প্রস্তুত করা যায়নি।'));
      }
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 5;
      const maxW = pageW - margin * 2;
      const maxH = pageH - margin * 2;
      const imgW = canvas.width;
      const imgH = canvas.height;
      const ratio = Math.min(maxW / imgW, maxH / imgH);
      const drawW = imgW * ratio;
      const drawH = imgH * ratio;
      const x = (pageW - drawW) / 2;
      const y = margin;
      const imgData = canvas.toDataURL('image/png');
      pdf.addImage(imgData, 'PNG', x, y, drawW, drawH, undefined, 'FAST');
      const safeName = `${stuRow.roll}_${stuRow.name}_${resultDoc.examTitle}`
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 64);
      pdf.save(`Transcript_${safeName}.pdf`);
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Failed to export PDF.', 'PDF ডাউনলোড করা যায়নি।'),
      });
    } finally {
      bulkCaptureDoneRef.current = null;
      setBulkCaptureRow(null);
      if (fromListButton) setSingleRowPdfId(null);
      else setDownloadingPdf(false);
    }
  };

  const handleDownloadTranscriptPdf = async () => {
    if (!selectedStudentRow) return;
    await exportSingleRowPdf(selectedStudentRow, false);
  };

  const getRowsForBulkAction = () => {
    if (selectedIds.size > 0) {
      const subset = filteredRows.filter((r) => selectedIds.has(r.studentId));
      if (subset.length > 0) return subset;
    }
    return filteredRows;
  };

  const handleBulkPrint = () => {
    const targets = getRowsForBulkAction();
    if (!resultDoc || targets.length === 0) return;
    void syncOnlineQrForRows(targets, true);
    setSelectedStudentRow(null);
    setSinglePrintRow(null);
    setBulkPrintMode(true);
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        window.print();
      }, 150);
    });
  };

  const handlePrintSingleRow = (stuRow: ExamStudentTabulationRow) => {
    if (!resultDoc) return;
    void syncOnlineQrForRows([stuRow], true);
    setSelectedStudentRow(null);
    setBulkPrintMode(false);
    setSinglePrintRow(stuRow);
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        window.print();
      }, 150);
    });
  };

  const handleExportAllPdf = async () => {
    const rowsToExport = [...getRowsForBulkAction()];
    if (!resultDoc || rowsToExport.length === 0 || bulkPdfProgress) return;
    void syncOnlineQrForRows(rowsToExport, true);
    setFeedback(null);
    setBulkPdfProgress({ current: 0, total: rowsToExport.length });
    try {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 5;
      const maxW = pageW - margin * 2;
      const maxH = pageH - margin * 2;

      for (let i = 0; i < rowsToExport.length; i += 1) {
        const stuRow = rowsToExport[i];
        setBulkPdfProgress({ current: i + 1, total: rowsToExport.length });
        const canvas = await renderOffscreenSheetToCanvas(stuRow, 1.75);
        if (!canvas) continue;
        if (i > 0) pdf.addPage();
        const ratio = Math.min(maxW / canvas.width, maxH / canvas.height);
        const drawW = canvas.width * ratio;
        const drawH = canvas.height * ratio;
        const x = (pageW - drawW) / 2;
        const y = margin;
        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', x, y, drawW, drawH, undefined, 'FAST');
      }

      const safeFile = `All_Marksheets_${className}_${section}_${resultDoc.examTitle}`
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 72);
      pdf.save(`${safeFile}.pdf`);
      setFeedback({
        type: 'success',
        text: tx(
          `Exported ${rowsToExport.length} marksheets into a single PDF.`,
          `${rowsToExport.length} জন শিক্ষার্থীর মার্কশীট একটি PDF-এ ডাউনলোড হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Failed to export combined PDF.', 'সমন্বিত PDF ডাউনলোড করা যায়নি।'),
      });
    } finally {
      bulkCaptureDoneRef.current = null;
      setBulkCaptureRow(null);
      setBulkPdfProgress(null);
    }
  };

  useEffect(() => {
    if (!selectedExam) {
      setResultDoc(null);
      setResultLoadError(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setResultLoadError(false);
    setFeedback(null);

    const resultId = makeResultId(selectedExam.id, className, shift, section);

    const fetchWithRetry = async () => {
      const delays = [0, 450, 950];
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < delays.length; attempt += 1) {
        if (delays[attempt] > 0) {
          await new Promise((r) => window.setTimeout(r, delays[attempt]));
        }
        if (cancelled) return;
        try {
          const res = await getExamResult(institute.id, resultId);
          if (!cancelled) {
            setResultDoc(res);
            setResultLoadError(false);
          }
          return;
        } catch (err) {
          lastErr = err;
        }
      }
      if (!cancelled) {
        setResultLoadError(true);
        setFeedback({
          type: 'error',
          text:
            lastErr instanceof Error
              ? lastErr.message
              : tx('Unable to load processed result.', 'প্রসেস করা ফলাফল লোড করা যায়নি।'),
        });
      }
    };

    void fetchWithRetry().finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [institute.id, selectedExam, className, shift, section, resultReloadNonce]);

  const getStudentRecord = (row: ExamStudentTabulationRow) =>
    studentLookup.byId.get(row.studentId) ||
    studentLookup.byCode.get(row.studentCode.trim().toLowerCase()) ||
    null;

  const getFailedSubjectCount = (row: ExamStudentTabulationRow) => {
    if (!resultDoc) return 0;
    let count = 0;
    for (const col of resultDoc.subjectColumns) {
      const sub = row.subjects[col.subjectId];
      if (!sub) continue;
      const isOpt = Boolean(sub.fourthSubject || col.subjectType === 'Optional (4th)');
      if (!isOpt && (sub.absent || !sub.passed)) count += 1;
    }
    return count;
  };

  const uploadedAssetCount = useMemo(
    () =>
      (assets.teacherSignUrl ? 1 : 0) +
      (assets.principalSignUrl ? 1 : 0) +
      (assets.officialSealUrl ? 1 : 0),
    [assets]
  );

  const tabulationColumns = useMemo(() => {
    if (!resultDoc) return [];
    const cols = resultDoc.subjectColumns;
    if (!tabCombinePapers) {
      return cols.map((col) => ({
        kind: 'single' as const,
        key: col.subjectId,
        col,
        col2: null,
        label: localizeSubjectName(col.subjectName, isBnUi),
        shortLabel: formatShortSubjectName(col.subjectName, isBnUi),
        codeLabel: col.subjectCode,
        fullMarks: col.fullMarks,
        isOptional: col.subjectType === 'Optional (4th)',
      }));
    }
    const used = new Set<number>();
    const out: Array<{
      kind: 'single' | 'combined';
      key: string;
      col: (typeof cols)[number];
      col2: (typeof cols)[number] | null;
      label: string;
      shortLabel: string;
      codeLabel: string;
      fullMarks: number;
      isOptional: boolean;
    }> = [];
    for (let i = 0; i < cols.length; i += 1) {
      if (used.has(i)) continue;
      const p1 = stripPaperSuffix(cols[i].subjectName);
      if (p1.paper === 1) {
        const baseLower = p1.base.toLowerCase();
        let partnerIdx = -1;
        for (let j = i + 1; j < cols.length; j += 1) {
          if (used.has(j)) continue;
          const p2 = stripPaperSuffix(cols[j].subjectName);
          if (p2.paper === 2 && p2.base.toLowerCase() === baseLower) {
            partnerIdx = j;
            break;
          }
        }
        if (partnerIdx !== -1) {
          const c1 = cols[i];
          const c2 = cols[partnerIdx];
          out.push({
            kind: 'combined',
            key: `comb_${c1.subjectId}_${c2.subjectId}`,
            col: c1,
            col2: c2,
            label: localizeSubjectName(p1.base, isBnUi),
            shortLabel: formatShortSubjectName(p1.base, isBnUi),
            codeLabel: `${c1.subjectCode}+${c2.subjectCode}`,
            fullMarks: c1.fullMarks + c2.fullMarks,
            isOptional: c1.subjectType === 'Optional (4th)' || c2.subjectType === 'Optional (4th)',
          });
          used.add(i);
          used.add(partnerIdx);
          continue;
        }
      }
      const c = cols[i];
      out.push({
        kind: 'single',
        key: c.subjectId,
        col: c,
        col2: null,
        label: localizeSubjectName(c.subjectName, isBnUi),
        shortLabel: formatShortSubjectName(c.subjectName, isBnUi),
        codeLabel: c.subjectCode,
        fullMarks: c.fullMarks,
        isOptional: c.subjectType === 'Optional (4th)',
      });
      used.add(i);
    }
    return out;
  }, [resultDoc, tabCombinePapers, isBnUi]);

  const tabulationMetaByStudent = useMemo(() => {
    const map = new Map<
      string,
      {
        gpa: number;
        letterGrade: string;
        passed: boolean;
        failedCount: number;
        absentCount: number;
        meritPosition: number;
        cells: Record<
          string,
          {
            total: number;
            grade: string;
            passed: boolean;
            absent: boolean;
            subText?: string;
            graceApplied?: number;
          }
        >;
      }
    >();
    if (!resultDoc) return map;

    const tempList: Array<{
      row: ExamStudentTabulationRow;
      gpa: number;
      letterGrade: string;
      passed: boolean;
      failedCount: number;
      absentCount: number;
      cells: Record<
        string,
        {
          total: number;
          grade: string;
          passed: boolean;
          absent: boolean;
          subText?: string;
          graceApplied?: number;
        }
      >;
    }> = [];

    for (const row of resultDoc.rows) {
      const cells: Record<
        string,
        {
          total: number;
          grade: string;
          passed: boolean;
          absent: boolean;
          subText?: string;
          graceApplied?: number;
        }
      > = {};

      if (!tabCombinePapers) {
        let failedCount = 0;
        let absentCount = 0;
        for (const col of resultDoc.subjectColumns) {
          const sub = row.subjects[col.subjectId];
          if (!sub) continue;
          const isOpt = Boolean(sub.fourthSubject || col.subjectType === 'Optional (4th)');
          if (!isOpt) {
            if (sub.absent) absentCount += 1;
            else if (!sub.passed) failedCount += 1;
          }
          cells[col.subjectId] = {
            total: sub.total,
            grade: sub.grade,
            passed: sub.passed,
            absent: sub.absent,
            graceApplied: sub.graceApplied,
          };
        }
        tempList.push({
          row,
          gpa: row.gpa,
          letterGrade: row.letterGrade,
          passed: row.passed,
          failedCount,
          absentCount,
          cells,
        });
      } else {
        const subjectRows = resultDoc.subjectColumns
          .map((col) => {
            const sub = row.subjects[col.subjectId];
            return sub ? { col, sub } : null;
          })
          .filter((x): x is { col: ExamResultDoc['subjectColumns'][number]; sub: ExamStudentTabulationRow['subjects'][string] } => Boolean(x));

        const displayRows: SubjectDisplayRow[] = buildCombinedDisplayRows(
          subjectRows,
          examSetup.gradeRules,
          true
        );
        const overall = computeCombinedOverallSummary(
          displayRows,
          examSetup.gradeRules,
          resultDoc.gradingScale
        );

        for (const item of displayRows) {
          if (item.combined && item.groupKey) {
            if (item.paperIndex !== 0) continue;
            const c = item.combined;
            const p1Str = c.p1Absent ? 'AB' : String(c.p1Total);
            const p2Str = c.p2Absent ? 'AB' : String(c.p2Total);
            cells[item.groupKey] = {
              total: c.total,
              grade: c.grade,
              passed: c.passed,
              absent: c.absentAll,
              subText: `${p1Str}+${p2Str}`,
            };
          } else {
            cells[item.col.subjectId] = {
              total: item.sub.total,
              grade: item.sub.grade,
              passed: item.sub.passed,
              absent: item.sub.absent,
              graceApplied: item.sub.graceApplied,
            };
          }
        }

        tempList.push({
          row,
          gpa: overall.hasCombined ? overall.gpa : row.gpa,
          letterGrade: overall.hasCombined ? overall.letterGrade : row.letterGrade,
          passed: overall.hasCombined ? overall.passed : row.passed,
          failedCount: overall.failedNames.length,
          absentCount: overall.absentNames.length,
          cells,
        });
      }
    }

    if (tabCombinePapers) {
      const passedSorted = tempList
        .filter((x) => x.passed)
        .sort((a, b) => {
          if (b.gpa !== a.gpa) return b.gpa - a.gpa;
          if (b.row.totalObtained !== a.row.totalObtained) return b.row.totalObtained - a.row.totalObtained;
          return a.row.roll.localeCompare(b.row.roll, undefined, { numeric: true });
        });
      const rankMap = new Map<string, number>();
      passedSorted.forEach((x, idx) => rankMap.set(x.row.studentId, idx + 1));
      for (const x of tempList) {
        map.set(x.row.studentId, {
          gpa: x.gpa,
          letterGrade: x.letterGrade,
          passed: x.passed,
          failedCount: x.failedCount,
          absentCount: x.absentCount,
          meritPosition: rankMap.get(x.row.studentId) || 0,
          cells: x.cells,
        });
      }
    } else {
      for (const x of tempList) {
        map.set(x.row.studentId, {
          gpa: x.gpa,
          letterGrade: x.letterGrade,
          passed: x.passed,
          failedCount: x.failedCount,
          absentCount: x.absentCount,
          meritPosition: x.row.meritPosition,
          cells: x.cells,
        });
      }
    }

    return map;
  }, [resultDoc, tabCombinePapers, examSetup.gradeRules]);

  const tabulationStats = useMemo(() => {
    const colStats: Record<string, { highest: number; passed: number; failed: number; absent: number }> = {};
    for (const c of tabulationColumns) {
      colStats[c.key] = { highest: 0, passed: 0, failed: 0, absent: 0 };
    }
    if (!resultDoc) {
      return {
        totalAppeared: 0,
        passedCount: 0,
        failedCount: 0,
        passRate: 0,
        highestTotal: 0,
        aPlusCount: 0,
        gradeCounts: [] as Array<[string, number]>,
        colStats,
      };
    }

    let passedCount = 0;
    let aPlusCount = 0;
    let highestTotal = 0;
    const gradeMap = new Map<string, number>();

    for (const row of resultDoc.rows) {
      const meta = tabulationMetaByStudent.get(row.studentId);
      const passed = meta ? meta.passed : row.passed;
      const grade = meta ? meta.letterGrade : row.letterGrade;
      if (passed) passedCount += 1;
      if (grade === 'A+') aPlusCount += 1;
      if (row.totalObtained > highestTotal) highestTotal = row.totalObtained;
      gradeMap.set(grade, (gradeMap.get(grade) || 0) + 1);

      if (meta) {
        for (const c of tabulationColumns) {
          const cell = meta.cells[c.key];
          if (!cell) continue;
          const st = colStats[c.key];
          if (cell.absent) {
            st.absent += 1;
          } else {
            if (cell.total > st.highest) st.highest = cell.total;
            if (cell.passed) st.passed += 1;
            else st.failed += 1;
          }
        }
      }
    }

    const totalAppeared = resultDoc.rows.length;
    const failedCount = totalAppeared - passedCount;
    const passRate = totalAppeared > 0 ? Math.round((passedCount / totalAppeared) * 100) : 0;
    const gradeOrder = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'D', 'F'];
    const gradeCounts = Array.from(gradeMap.entries()).sort((a, b) => {
      const ai = gradeOrder.indexOf(a[0]);
      const bi = gradeOrder.indexOf(b[0]);
      if (ai === -1 && bi === -1) return a[0].localeCompare(b[0]);
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });

    return {
      totalAppeared,
      passedCount,
      failedCount,
      passRate,
      highestTotal,
      aPlusCount,
      gradeCounts,
      colStats,
    };
  }, [resultDoc, tabulationColumns, tabulationMetaByStudent]);

  const readinessStats = useMemo(() => {
    if (!resultDoc) return { total: 0, withPhoto: 0, missingPhoto: 0, aPlus: 0, gradeCounts: [] as Array<[string, number]> };
    let withPhoto = 0;
    let aPlus = 0;
    const counts = new Map<string, number>();
    for (const r of resultDoc.rows) {
      const rec =
        studentLookup.byId.get(r.studentId) ||
        studentLookup.byCode.get(r.studentCode.trim().toLowerCase());
      if (rec?.photoUrl) withPhoto += 1;
      if (r.letterGrade === 'A+') aPlus += 1;
      counts.set(r.letterGrade, (counts.get(r.letterGrade) || 0) + 1);
    }
    const gradeOrder = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'D', 'F'];
    const gradeCounts = Array.from(counts.entries()).sort((a, b) => {
      const ai = gradeOrder.indexOf(a[0]);
      const bi = gradeOrder.indexOf(b[0]);
      if (ai === -1 && bi === -1) return a[0].localeCompare(b[0]);
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });
    return {
      total: resultDoc.rows.length,
      withPhoto,
      missingPhoto: resultDoc.rows.length - withPhoto,
      aPlus,
      gradeCounts,
    };
  }, [resultDoc, studentLookup]);

  const smartSearch = useMemo(() => {
    const raw = searchQuery.trim();
    const q = raw.toLowerCase();
    if (!q) {
      return {
        kind: 'none' as const,
        label: '',
        minRoll: null as number | null,
        maxRoll: null as number | null,
        grade: '',
        text: '',
      };
    }
    if (q === 'pass' || q === 'passed' || q === 'পাস' || q === 'উত্তীর্ণ') {
      return { kind: 'passed' as const, label: tx('Pass', 'পাস'), minRoll: null, maxRoll: null, grade: '', text: '' };
    }
    if (q === 'fail' || q === 'failed' || q === 'ফেল' || q === 'অনুত্তীর্ণ') {
      return { kind: 'failed' as const, label: tx('Fail', 'ফেল'), minRoll: null, maxRoll: null, grade: '', text: '' };
    }
    if (q === 'no photo' || q === 'nophoto' || q === 'missing photo' || q === 'ছবি নেই') {
      return { kind: 'no-photo' as const, label: tx('No Photo', 'ছবি নেই'), minRoll: null, maxRoll: null, grade: '', text: '' };
    }
    const normalizedGrade = q.toUpperCase();
    if (['A+', 'A', 'A-', 'B', 'C', 'D', 'F'].includes(normalizedGrade)) {
      return {
        kind: 'grade' as const,
        label: `${tx('Grade', 'গ্রেড')} ${normalizedGrade}`,
        minRoll: null,
        maxRoll: null,
        grade: normalizedGrade,
        text: '',
      };
    }
    const rangeMatch = q.match(/^(\d+)\s*(?:-|–|—|to|হতে|থেকে)\s*(\d+)$/);
    if (rangeMatch) {
      const a = parseInt(rangeMatch[1], 10);
      const b = parseInt(rangeMatch[2], 10);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        const minRoll = Math.min(a, b);
        const maxRoll = Math.max(a, b);
        return {
          kind: 'roll-range' as const,
          label: `${tx('Roll', 'রোল')} ${minRoll}–${maxRoll}`,
          minRoll,
          maxRoll,
          grade: '',
          text: '',
        };
      }
    }
    return { kind: 'text' as const, label: '', minRoll: null, maxRoll: null, grade: '', text: q };
  }, [searchQuery, tx]);

  const filteredRows = useMemo(() => {
    if (!resultDoc) return [];
    const minRoll = rollFrom.trim() !== '' ? Number(rollFrom) : null;
    const maxRoll = rollTo.trim() !== '' ? Number(rollTo) : null;
    const hasMin = minRoll !== null && Number.isFinite(minRoll);
    const hasMax = maxRoll !== null && Number.isFinite(maxRoll);

    let rows = resultDoc.rows.filter((r) => {
      const stuRec =
        studentLookup.byId.get(r.studentId) ||
        studentLookup.byCode.get(r.studentCode.trim().toLowerCase());
      const tabMeta = reportView === 'tabulation' ? tabulationMetaByStudent.get(r.studentId) : null;
      const effPassed = tabMeta ? tabMeta.passed : r.passed;
      const effGrade = tabMeta ? tabMeta.letterGrade : r.letterGrade;

      if (smartSearch.kind === 'passed' && !effPassed) return false;
      if (smartSearch.kind === 'failed' && effPassed) return false;
      if (smartSearch.kind === 'no-photo' && stuRec?.photoUrl) return false;
      if (smartSearch.kind === 'grade' && effGrade.toUpperCase() !== smartSearch.grade) {
        return false;
      }
      if (smartSearch.kind === 'roll-range') {
        const parsedRoll = parseInt(r.roll.replace(/\D+/g, ''), 10);
        if (!Number.isFinite(parsedRoll)) return false;
        if (smartSearch.minRoll !== null && parsedRoll < smartSearch.minRoll) return false;
        if (smartSearch.maxRoll !== null && parsedRoll > smartSearch.maxRoll) return false;
      }
      if (smartSearch.kind === 'text' && smartSearch.text) {
        const q = smartSearch.text;
        const matchQ =
          r.name.toLowerCase().includes(q) ||
          r.studentCode.toLowerCase().includes(q) ||
          r.roll.toLowerCase().includes(q) ||
          (r.group || '').toLowerCase().includes(q) ||
          (stuRec?.fatherName || '').toLowerCase().includes(q) ||
          (stuRec?.motherName || '').toLowerCase().includes(q);
        if (!matchQ) return false;
      }
      if (hasMin || hasMax) {
        const parsedRoll = parseInt(r.roll.replace(/\D+/g, ''), 10);
        if (Number.isFinite(parsedRoll)) {
          if (hasMin && parsedRoll < minRoll!) return false;
          if (hasMax && parsedRoll > maxRoll!) return false;
        } else {
          return false;
        }
      }
      if (statusFilter === 'passed' && !effPassed) return false;
      if (statusFilter === 'failed' && effPassed) return false;
      if (statusFilter === 'a-plus' && effGrade !== 'A+') return false;
      if (reportView === 'marksheet' && statusFilter === 'no-photo' && stuRec?.photoUrl) return false;
      if (gradeFilter && effGrade !== gradeFilter) return false;
      return true;
    });

    rows = [...rows].sort((a, b) => {
      if (sortBy === 'merit') {
        const amRaw =
          reportView === 'tabulation'
            ? tabulationMetaByStudent.get(a.studentId)?.meritPosition ?? a.meritPosition
            : a.meritPosition;
        const bmRaw =
          reportView === 'tabulation'
            ? tabulationMetaByStudent.get(b.studentId)?.meritPosition ?? b.meritPosition
            : b.meritPosition;
        const am = amRaw > 0 ? amRaw : 999999;
        const bm = bmRaw > 0 ? bmRaw : 999999;
        if (am !== bm) return am - bm;
        return b.totalObtained - a.totalObtained;
      }
      if (sortBy === 'total') {
        if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
        return a.roll.localeCompare(b.roll, undefined, { numeric: true });
      }
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name);
      }
      return a.roll.localeCompare(b.roll, undefined, { numeric: true });
    });
    return rows;
  }, [resultDoc, smartSearch, rollFrom, rollTo, reportView, statusFilter, gradeFilter, sortBy, studentLookup, tabulationMetaByStudent]);

  const activeSplitRow = useMemo(() => {
    if (filteredRows.length === 0) return null;
    if (splitStudentId) {
      const found = filteredRows.find((r) => r.studentId === splitStudentId);
      if (found) return found;
    }
    return filteredRows[0];
  }, [filteredRows, splitStudentId]);

  const activeSplitIndex = useMemo(() => {
    if (!activeSplitRow) return -1;
    return filteredRows.findIndex((r) => r.studentId === activeSplitRow.studentId);
  }, [filteredRows, activeSplitRow]);

  useEffect(() => {
    if (reportView !== 'marksheet') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === '/' && !isEditable && !selectedStudentRow) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (isEditable) return;
      if (selectedStudentRow) {
        const idx = filteredRows.findIndex((r) => r.studentId === selectedStudentRow.studentId);
        if (e.key === 'ArrowLeft' && idx > 0) {
          setSelectedStudentRow(filteredRows[idx - 1]);
        } else if (e.key === 'ArrowRight' && idx >= 0 && idx < filteredRows.length - 1) {
          setSelectedStudentRow(filteredRows[idx + 1]);
        } else if (e.key === 'Escape') {
          setSelectedStudentRow(null);
        }
        return;
      }
      if (marksheetViewMode === 'split' && filteredRows.length > 0) {
        const curIdx = activeSplitRow
          ? filteredRows.findIndex((r) => r.studentId === activeSplitRow.studentId)
          : 0;
        if (e.key === 'ArrowDown' && curIdx < filteredRows.length - 1) {
          e.preventDefault();
          setSplitStudentId(filteredRows[curIdx + 1].studentId);
        } else if (e.key === 'ArrowUp' && curIdx > 0) {
          e.preventDefault();
          setSplitStudentId(filteredRows[curIdx - 1].studentId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reportView, marksheetViewMode, filteredRows, activeSplitRow, selectedStudentRow]);

  const selectedVisibleCount = useMemo(
    () => filteredRows.filter((r) => selectedIds.has(r.studentId)).length,
    [filteredRows, selectedIds]
  );

  const allVisibleSelected =
    filteredRows.length > 0 && selectedVisibleCount === filteredRows.length;

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const r of filteredRows) next.delete(r.studentId);
      } else {
        for (const r of filteredRows) next.add(r.studentId);
      }
      return next;
    });
  };

  const toggleSelectRow = (studentId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const bulkTargetRows = useMemo(() => {
    if (selectedIds.size > 0) {
      const subset = filteredRows.filter((r) => selectedIds.has(r.studentId));
      if (subset.length > 0) return subset;
    }
    return filteredRows;
  }, [filteredRows, selectedIds]);

  const selectedRowIndex = useMemo(() => {
    if (!selectedStudentRow) return -1;
    return filteredRows.findIndex((r) => r.studentId === selectedStudentRow.studentId);
  }, [filteredRows, selectedStudentRow]);

  const buildShareDataForRow = (row: ExamStudentTabulationRow) => {
    if (!resultDoc) return null;
    const serialNo = buildTranscriptSerial(
      institute.code,
      resultDoc.academicYear,
      row.studentCode,
      row.roll,
      row.studentId
    );
    const verifyCode = computeTranscriptVerificationCode(institute.id, resultDoc, row);
    const publicToken = computePublicTranscriptToken(
      institute.id,
      resultDoc.resultId,
      row.studentId,
      verifyCode
    );
    const verifyUrl = buildVerifyUrl({
      instituteCode: institute.code,
      instituteName: institute.name,
      serialNo,
      studentName: row.name,
      studentCode: row.studentCode,
      roll: row.roll,
      className: resultDoc.className,
      examTitle: resultDoc.examTitle,
      totalObtained: row.totalObtained,
      totalFull: row.totalFull,
      gpa: row.gpa,
      grade: row.letterGrade,
      passed: row.passed,
      verifyCode,
      publicToken,
      compact: true,
    });
    const summaryText = [
      `${institute.name}`,
      `${resultDoc.examTitle} (${resultDoc.academicYear})`,
      `Student: ${row.name} | Roll: ${row.roll} | ID: ${row.studentCode}`,
      `Class: ${resultDoc.className} (${resultDoc.section})`,
      `Marks: ${row.totalObtained}/${row.totalFull} | GPA: ${row.gpa.toFixed(2)} | Grade: ${row.letterGrade}`,
      `Status: ${row.passed ? 'PASSED' : 'FAILED'}`,
      `Online Marksheet: ${verifyUrl}`,
    ].join('\n');
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(summaryText)}`;
    return { serialNo, verifyCode, verifyUrl, whatsappUrl };
  };

  const selectedShareData = useMemo(() => {
    if (!selectedStudentRow || !resultDoc) return null;
    return buildShareDataForRow(selectedStudentRow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStudentRow, resultDoc, institute.id, institute.code, institute.name]);

  const handleCopyVerifyLink = async (row?: ExamStudentTabulationRow) => {
    const targetRow = row || selectedStudentRow;
    const target = row ? buildShareDataForRow(row) : selectedShareData;
    if (!target || !targetRow || !resultDoc) return;
    if (canEdit && currentUid) {
      void syncSinglePublicTranscript({
        institute,
        resultDoc,
        row: targetRow,
        student: students.find((s) => s.id === targetRow.studentId) || null,
        gradeRules: examSetup.gradeRules,
        classOrder: masterConfig.classes,
        assets,
        conduct: conductMap[targetRow.studentId] || '',
        options: { ...transcriptOpts, customRemark: '' },
        updatedByUid: currentUid,
      }).catch(() => {});
    }
    try {
      await navigator.clipboard.writeText(target.verifyUrl);
      if (row) {
        setCopiedRowId(row.studentId);
        window.setTimeout(() => setCopiedRowId((cur) => (cur === row.studentId ? null : cur)), 2000);
      } else {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2200);
      }
    } catch {
      setFeedback({
        type: 'error',
        text: tx('Could not copy verification link.', 'ভেরিফিকেশন লিংক কপি করা যায়নি।'),
      });
    }
  };

  const renderDesignControls = (opts?: { rowForRemark?: ExamStudentTabulationRow }) => {
    const activeTab = designTab;
    return (
      <div className="space-y-3 text-xs">
        {/* Tabbed Design Switcher */}
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 pb-2">
          {(
            [
              ['layout', tx('Layout & Language', 'লেআউট ও ভাষা')],
              ['content', tx('Display Options', 'তথ্য দেখানো')],
              ['signs', tx(`Signatures & Seal (${uploadedAssetCount}/3)`, `স্বাক্ষর ও সিল (${uploadedAssetCount}/3)`)],
            ] as const
          ).map(([tabKey, tabLabel]) => (
            <button
              key={tabKey}
              type="button"
              onClick={() => setDesignTab(tabKey)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                activeTab === tabKey
                  ? 'bg-[#0f4c5c] text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              {tabLabel}
            </button>
          ))}
        </div>

        {activeTab === 'layout' && (
          <div className="space-y-3">
            {/* 6-Template Visual Picker Cards */}
            <div>
              <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                {tx('Choose Marksheet Template:', 'মার্কশিট টেমপ্লেট বাছাই করুন:')}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {(
                  [
                    {
                      id: 'classic',
                      name: tx('Board Classic', 'বোর্ড ক্লাসিক'),
                      desc: tx('Teal & Gold Frame', 'টিল ও সোনালি ফ্রেম'),
                      outer: 'border-[2px] border-double border-[#0f4c5c]',
                      bar: 'bg-[#0f4c5c]',
                      accent: 'bg-[#b48a3e]',
                      tint: 'bg-[#f4f8f9]',
                    },
                    {
                      id: 'center',
                      name: tx('Center Crest', 'সেন্টার লোগো'),
                      desc: tx('Center Logo · Left Photo', 'মাঝে লোগো · বামে ছবি'),
                      outer: 'border-[2px] border-double border-[#1e3a5f]',
                      bar: 'bg-[#1e3a5f]',
                      accent: 'bg-[#b88b32]',
                      tint: 'bg-[#f6f8fc]',
                    },
                    {
                      id: 'modern',
                      name: tx('Modern Clean', 'মডার্ন ক্লিন'),
                      desc: tx('Minimal Gradient Bar', 'মিনিমাল গ্রেডিয়েন্ট'),
                      outer: 'border border-slate-300',
                      bar: 'bg-gradient-to-r from-[#0f4c5c] via-[#0f8f7f] to-[#1e40af]',
                      accent: 'bg-slate-800',
                      tint: 'bg-slate-50',
                    },
                    {
                      id: 'royal',
                      name: tx('Royal Navy', 'রয়্যাল নেভি ও গোল্ড'),
                      desc: tx('Navy & Gold Prestige', 'নেভি ও গোল্ডেন বর্ডার'),
                      outer: 'border-[2px] border-double border-[#14213d]',
                      bar: 'bg-[#14213d]',
                      accent: 'bg-[#c59b38]',
                      tint: 'bg-[#faf6eb]',
                    },
                    {
                      id: 'emerald',
                      name: tx('Emerald Heritage', 'এমেরাল্ড হেরিটেজ'),
                      desc: tx('Green & Gold Classic', 'সবুজ ও সোনালি ডিজাইন'),
                      outer: 'border-[2px] border-double border-[#065f46]',
                      bar: 'bg-[#065f46]',
                      accent: 'bg-[#b78f3c]',
                      tint: 'bg-[#f4fbf7]',
                    },
                    {
                      id: 'minimal',
                      name: tx('Ink-Saver B&W', 'সাদাকালো মিনিমাল'),
                      desc: tx('High-Contrast Print', 'কম কালির প্রিন্ট'),
                      outer: 'border-2 border-neutral-800',
                      bar: 'bg-neutral-200 border-b border-neutral-800',
                      accent: 'bg-neutral-700',
                      tint: 'bg-white',
                    },
                  ] as const
                ).map((t) => {
                  const selected = transcriptOpts.template === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTranscriptOpts((o) => ({ ...o, template: t.id }))}
                      className={`group text-left rounded-xl p-2 border transition-all cursor-pointer ${
                        selected
                          ? 'bg-white border-[#0f4c5c] ring-2 ring-[#0f4c5c]/20 shadow-xs'
                          : 'bg-white border-slate-200 hover:border-[#0f4c5c]/50'
                      }`}
                    >
                      {/* Mini Swatch Preview */}
                      <div className={`h-11 rounded-md overflow-hidden mb-1.5 flex flex-col justify-between p-1 ${t.outer} ${t.tint}`}>
                        {t.id === 'center' ? (
                          <div className="flex items-center justify-between gap-1">
                            <div className="w-2.5 h-3 rounded-[1px] bg-[#1e3a5f]/30 border border-[#b88b32]/70 shrink-0" />
                            <div className="flex flex-col items-center gap-[1.5px] flex-1">
                              <div className="w-2.5 h-2.5 rounded-full bg-[#1e3a5f] border border-[#b88b32]" />
                              <div className="h-[2px] w-4/5 rounded bg-[#1e3a5f]/65" />
                            </div>
                            <div className="w-2.5 h-3 rounded-[1px] bg-slate-300/80 shrink-0" />
                          </div>
                        ) : (
                          <div className={`h-2 w-full rounded-[2px] ${t.bar}`} />
                        )}
                        <div className="space-y-[2px]">
                          <div className="h-[3px] w-4/5 rounded bg-slate-300/90" />
                          <div className="flex items-center gap-1">
                            <div className="h-[3px] flex-1 rounded bg-slate-300/70" />
                            <div className={`h-[4px] w-3 rounded-[1px] ${t.accent}`} />
                          </div>
                        </div>
                        <div className="flex justify-between pt-[1px]">
                          <div className="h-[1.5px] w-3 bg-slate-400" />
                          <div className="h-[1.5px] w-3 bg-slate-400" />
                          <div className="h-[1.5px] w-3 bg-slate-400" />
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold text-slate-900 truncate">
                          {t.name}
                        </span>
                        {selected && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#0f4c5c] shrink-0" />
                        )}
                      </div>
                      <div className="text-[9.5px] text-slate-500 truncate mt-0.5">
                        {t.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1 border-t border-slate-200/70">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500">
                  {tx('Language:', 'ভাষা:')}
                </span>
                <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setTranscriptOpts((o) => ({ ...o, transcriptLang: 'en' }))}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      transcriptOpts.transcriptLang !== 'bn'
                        ? 'bg-[#0f8f7f] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => setTranscriptOpts((o) => ({ ...o, transcriptLang: 'bn' }))}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      transcriptOpts.transcriptLang === 'bn'
                        ? 'bg-[#0f8f7f] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    বাংলা
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['bnDigits', tx('Bengali Digits', 'বাংলা সংখ্যা')],
                    ['bwMode', tx('B&W Print', 'সাদাকালো প্রিন্ট')],
                    ['combinePapers', tx('Combine 1st+2nd', '১ম+২য় পত্র একত্র')],
                  ] as const
                ).map(([key, label]) => {
                  const active = transcriptOpts[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTranscriptOpts((o) => ({ ...o, [key]: !o[key] }))}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                          : 'bg-white border-slate-300 text-slate-600 hover:border-[#0f8f7f]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'content' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['showGradeScale', tx('Grading Scale', 'গ্রেডিং স্কেল')],
                ['showHighest', tx('Highest Mark', 'সর্বোচ্চ নম্বর')],
                ['showPhoto', tx('Photo', 'ছবি')],
                ['showWatermark', tx('Watermark', 'ওয়াটারমার্ক')],
                ['showChart', tx('Mini Chart', 'বার চার্ট')],
                ['showPromotion', tx('Promotion', 'প্রমোশন')],
                ['showVerification', tx('Seal & Verify', 'সিল ও যাচাই')],
                ['showQr', tx('QR Code', 'QR কোড')],
                ['showInWords', tx('In Words', 'কথায় নম্বর')],
                ['showPrevComparison', tx('Prev Term', 'পূর্ববর্তী তুলনা')],
              ] as const
            ).map(([key, label]) => {
              const active = transcriptOpts[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTranscriptOpts((o) => ({ ...o, [key]: !o[key] }))}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                      : 'bg-white border-slate-300 text-slate-600 hover:border-[#0f8f7f]'
                  }`}
                >
                  {active ? '✓ ' : ''}
                  {label}
                </button>
              );
            })}
          </div>
        )}

        {activeTab === 'signs' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                ['teacherSignUrl', tx('Class Teacher', 'শ্রেণি শিক্ষক')],
                ['principalSignUrl', tx('Principal / Head', 'অধ্যক্ষ / প্রধান শিক্ষক')],
                ['officialSealUrl', tx('Official Seal', 'অফিসিয়াল সিল')],
              ] as const
            ).map(([assetKey, label]) => {
              const preview = assets[assetKey];
              return (
                <div
                  key={assetKey}
                  className="bg-white border border-slate-200 rounded-lg p-2 flex flex-col gap-1.5"
                >
                  <div className="text-[10px] font-semibold text-slate-600 truncate">
                    {label}
                  </div>
                  <div className="h-11 rounded border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden px-1">
                    {preview ? (
                      <img
                        src={preview}
                        alt={label}
                        className="max-h-10 max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-[10px] text-slate-400">PNG / JPG</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <label className="flex-1 text-center px-2 py-1 text-[10px] font-semibold bg-[#0f4c5c]/10 text-[#0f4c5c] hover:bg-[#0f4c5c]/20 rounded cursor-pointer">
                      {preview ? tx('Change', 'পরিবর্তন') : tx('Upload', 'আপলোড')}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0] || null;
                          void handleUploadAsset(assetKey, f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {preview && (
                      <button
                        type="button"
                        onClick={() => handleRemoveAsset(assetKey)}
                        title={tx('Remove', 'মুছে ফেলুন')}
                        className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {opts?.rowForRemark && (
          <div className="pt-2 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
            <div className="sm:col-span-2 flex items-center gap-2">
              <label className="text-[11px] font-semibold text-slate-700 shrink-0">
                {tx('Custom Remark:', 'কাস্টম মন্তব্য:')}
              </label>
              <input
                type="text"
                value={customRemarksByStudent[opts.rowForRemark.studentId] || ''}
                onChange={(e) => {
                  const sid = opts.rowForRemark!.studentId;
                  setCustomRemarksByStudent((prev) => ({ ...prev, [sid]: e.target.value }));
                }}
                placeholder={tx(
                  'Leave blank to use auto-generated remark...',
                  'ফাঁকা রাখলে স্বয়ংক্রিয় মন্তব্য বসবে...'
                )}
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0f8f7f]"
              />
            </div>
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-semibold text-slate-700 shrink-0">
                {tx('Conduct:', 'আচরণ:')}
              </label>
              <select
                value={conductMap[opts.rowForRemark.studentId] || ''}
                onChange={(e) =>
                  handleConductChange(opts.rowForRemark!.studentId, e.target.value as ConductRating)
                }
                className="flex-1 min-w-0 px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0f8f7f]"
              >
                <option value="">{tx('Auto / None', 'স্বয়ংক্রিয় / খালি')}</option>
                {CONDUCT_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>
    );
  };

  const handleTogglePublish = async () => {
    if (!canEdit || !resultDoc) return;
    setUpdatingPublish(true);
    setFeedback(null);
    try {
      const nextPublished = !resultDoc.published;
      await togglePublishExamResult(institute.id, currentUid, resultDoc.resultId, nextPublished);
      setResultDoc({ ...resultDoc, published: nextPublished });
      if (nextPublished) {
        void syncOnlineQrForRows(resultDoc.rows, true);
      }
      setFeedback({
        type: 'success',
        text: nextPublished
          ? tx(
              'Result published and online QR marksheets are syncing.',
              'ফলাফল প্রকাশিত হয়েছে এবং অনলাইন QR মার্কশিট সিঙ্ক হচ্ছে।'
            )
          : tx('Result reverted to Draft / Unpublished.', 'ফলাফল ড্রাফট অবস্থায় ফেরানো হয়েছে।'),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to update publish state.', 'প্রকাশের অবস্থা পরিবর্তন করা যায়নি।'),
      });
    } finally {
      setUpdatingPublish(false);
    }
  };

  const exportTabulationCsv = () => {
    if (!resultDoc) return;
    const subjectHeaders = tabulationColumns.map(
      (c) => `${c.codeLabel} ${c.label} (${c.fullMarks})`
    );
    const headers = [
      'Roll',
      'Student ID',
      'Student Name',
      'Group',
      ...subjectHeaders,
      'Total Obtained',
      'Full Marks',
      resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA',
      'Grade',
      'Merit Position',
      'Status',
    ];

    const exportRows = filteredRows.length > 0 ? filteredRows : resultDoc.rows;
    const csvRows = exportRows.map((r) => {
      const meta = tabulationMetaByStudent.get(r.studentId);
      const subjValues = tabulationColumns.map((col) => {
        const cell = meta?.cells[col.key];
        if (!cell) return '-';
        if (cell.absent) return 'AB (0)';
        return cell.subText
          ? `${cell.total} [${cell.subText}] (${cell.grade})`
          : `${cell.total} (${cell.grade})`;
      });
      const effGpa = meta ? meta.gpa : r.gpa;
      const effGrade = meta ? meta.letterGrade : r.letterGrade;
      const effRank = meta ? meta.meritPosition : r.meritPosition;
      const effPassed = meta ? meta.passed : r.passed;
      return [
        r.roll,
        r.studentCode,
        r.name,
        r.group,
        ...subjValues,
        String(r.totalObtained),
        String(r.totalFull),
        effGpa.toFixed(2),
        effGrade,
        effRank > 0 ? String(effRank) : '-',
        effPassed ? 'Passed' : 'Failed',
      ]
        .map((v) => `"${v.replace(/"/g, '""')}"`)
        .join(',');
    });

    // Include UTF-8 BOM so Bengali subject names open properly in Excel
    const csv = '\uFEFF' + [headers.join(','), ...csvRows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${institute.code}_tabulation_${className}_${section}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const scaleLabel = resultDoc?.gradingScale === 'cgpa4' ? 'CGPA (4.00)' : 'GPA (5.00)';

  return (
    <div className="space-y-5">
      {/* Main Tabulation View (Hidden in print if individual transcript modal, single row print, or bulk print mode is active) */}
      <div className={selectedStudentRow || singlePrintRow || bulkPrintMode ? 'print:hidden space-y-5' : 'space-y-4'}>
        {feedback && (
          <div
            className={`ip-anim-toast print:hidden px-4 py-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {feedback.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
            {feedback.type === 'error' && resultLoadError && (
              <button
                type="button"
                onClick={() => setResultReloadNonce((n) => n + 1)}
                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer shrink-0"
              >
                {tx('Retry', 'আবার চেষ্টা করুন')}
              </button>
            )}
          </div>
        )}

        {/* Header */}
        <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900 tracking-tight">
              {reportView === 'marksheet'
                ? tx('Student Marksheets & Transcripts', 'শিক্ষার্থীর মার্কশীট ও ট্রান্সক্রিপ্ট')
                : tx('Tabulation Sheet & Marksheets', 'ট্যাবুলেশন শিট ও মার্কশীট')}
            </h1>
            <p className="text-[13px] text-slate-500 mt-0.5">
              {tx(
                'Review processed class-section tabulation, export CSV, publish results, and print student transcripts.',
                'প্রসেস করা শ্রেণি-শাখার ফলাফল দেখুন, CSV ডাউনলোড করুন, প্রকাশ করুন এবং শিক্ষার্থীর মার্কশীট প্রিন্ট করুন।'
              )}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full lg:w-auto">
            <div className="inline-flex w-full sm:w-auto rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setReportView('tabulation')}
                className={`flex-1 sm:flex-none px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  reportView === 'tabulation'
                    ? 'bg-white text-[#2563eb] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tx('Tabulation Sheet', 'ট্যাবুলেশন শিট')}
              </button>
              <button
                type="button"
                onClick={() => setReportView('marksheet')}
                className={`flex-1 sm:flex-none px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  reportView === 'marksheet'
                    ? 'bg-white text-[#2563eb] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tx('Student Marksheets', 'শিক্ষার্থী মার্কশীট')}
              </button>
            </div>
            {resultDoc && (
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto">
                {reportView === 'tabulation' ? (
                  <>
                    <button
                      type="button"
                      onClick={exportTabulationCsv}
                      className="flex-1 sm:flex-none h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{tx('CSV', 'CSV')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="flex-1 sm:flex-none h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold text-[#0f4c5c] bg-[#ecfeff] border border-[#0f4c5c]/30 hover:bg-[#cffafe] rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>{tx('Print', 'প্রিন্ট')}</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowPageDesignBar((v) => !v)}
                      className={`h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold rounded-lg border cursor-pointer transition-colors whitespace-nowrap ${
                        showPageDesignBar
                          ? 'bg-[#0f4c5c] text-white border-[#0f4c5c]'
                          : 'bg-white text-[#0f4c5c] border-[#0f4c5c]/35 hover:bg-[#ecfeff]'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>{tx('Design & Signatures', 'ডিজাইন ও স্বাক্ষর')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={bulkTargetRows.length === 0 || Boolean(bulkPdfProgress)}
                      onClick={handleBulkPrint}
                      className="h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold text-[#0f4c5c] bg-[#ecfeff] border border-[#0f4c5c]/30 hover:bg-[#cffafe] rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>
                        {selectedIds.size > 0 || filteredRows.length !== resultDoc.rows.length
                          ? tx(`Print (${bulkTargetRows.length})`, `প্রিন্ট (${bulkTargetRows.length})`)
                          : tx('Print All', 'সব প্রিন্ট')}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={bulkTargetRows.length === 0 || Boolean(bulkPdfProgress)}
                      onClick={() => void handleExportAllPdf()}
                      className="h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      {bulkPdfProgress ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>
                            {bulkPdfProgress.current}/{bulkPdfProgress.total} PDF
                          </span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5" />
                          <span>
                            {selectedIds.size > 0 || filteredRows.length !== resultDoc.rows.length
                              ? tx(`PDF (${bulkTargetRows.length})`, `PDF (${bulkTargetRows.length})`)
                              : tx('All PDF', 'সব PDF')}
                          </span>
                        </>
                      )}
                    </button>
                  </>
                )}
                {canEdit && (
                  <button
                    type="button"
                    disabled={updatingPublish}
                    onClick={handleTogglePublish}
                    className={`flex-1 sm:flex-none h-9 inline-flex items-center justify-center gap-1.5 px-3.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                      resultDoc.published
                        ? 'bg-slate-900 text-white hover:bg-slate-800'
                        : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
                    }`}
                  >
                    {resultDoc.published ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>{tx('Unpublish', 'আনপাবলিশ')}</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>{tx('Publish', 'প্রকাশ করুন')}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Filter Controls (Collapsible compact bar once loaded) */}
        {resultDoc && !filtersExpanded ? (
          <div className="print:hidden bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
              <span className="text-sm font-bold text-slate-900 truncate">
                {selectedExam ? `${selectedExam.title} (${selectedExam.academicYear})` : resultDoc.examTitle}
              </span>
              <span className="text-slate-300">·</span>
              <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
                <span>{department}</span>
                <span className="text-slate-300">/</span>
                <span className="text-[#0f4c5c]">{className}</span>
                <span className="text-slate-300">·</span>
                <span>{shift}</span>
                <span className="text-slate-300">·</span>
                <span>
                  {tx('Sec', 'শাখা')} {section}
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFiltersExpanded(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0f4c5c] bg-[#ecfeff] border border-[#0f4c5c]/30 hover:bg-[#cffafe] rounded-lg cursor-pointer transition-colors shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{tx('Change Class / Exam', 'পরীক্ষা / শ্রেণি বদলান')}</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
            {resultDoc && (
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                  {tx('Select Exam, Class & Section', 'পরীক্ষা, শ্রেণি ও শাখা নির্বাচন করুন')}
                </span>
                <button
                  type="button"
                  onClick={() => setFiltersExpanded(false)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{tx('Done', 'সম্পন্ন')}</span>
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
              <div className="col-span-2 lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  {tx('Examination Term', 'পরীক্ষার নাম')}
                </label>
                <select
                  value={selectedExam?.id || ''}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                  className="w-full px-3 py-2.5 text-[13px] border border-slate-300 rounded-lg bg-white font-medium text-slate-900 focus:outline-none focus:border-[#0f4c5c]"
                >
                  {examOptions.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title} ({ex.academicYear})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  {tx('Department / Wing', 'বিভাগ / উইং')}
                </label>
                <select
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full px-3 py-2.5 text-[13px] border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#0f4c5c]"
                >
                  {masterConfig.departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  {tx('Class', 'শ্রেণি')}
                </label>
                <select
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  className="w-full px-3 py-2.5 text-[13px] border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#0f4c5c]"
                >
                  {classOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  {tx('Shift', 'শিফট')}
                </label>
                <select
                  value={shift}
                  onChange={(e) => setShift(e.target.value)}
                  className="w-full px-3 py-2.5 text-[13px] border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#0f4c5c]"
                >
                  {masterConfig.shifts.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  {tx('Section', 'শাখা')}
                </label>
                <select
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  className="w-full px-3 py-2.5 text-[13px] border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#0f4c5c]"
                >
                  {masterConfig.sections.map((sec) => (
                    <option key={sec} value={sec}>
                      {sec}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
            {tx('Loading processed tabulation sheet...', 'প্রসেস করা ফলাফল লোড হচ্ছে...')}
          </div>
        ) : !resultDoc ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
            <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="text-sm font-bold text-slate-900">
              {tx('No Processed Result Yet', 'এখনো কোনো ফলাফল প্রসেস করা হয়নি')}
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {tx('Subject marks for', 'এই পরীক্ষার জন্য')}{' '}
              <strong>
                {department} · {className} · {shift} · {tx('Section', 'শাখা')} {section}
              </strong>{' '}
              {tx(
                'have not been aggregated for this exam yet.',
                'এর বিষয়ভিত্তিক নম্বর এখনো একত্রিত (Process) করা হয়নি।'
              )}
            </p>
            <button
              type="button"
              onClick={onGoMarks}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
            >
              {tx('Go to Mark Input & Process', 'নম্বর এন্ট্রি ও প্রসেস-এ যান')}
            </button>
          </div>
        ) : (
          <>
            {/* Print-Only Header (moved inside Tabulation Landscape Sheet when reportView === 'tabulation') */}
            {reportView !== 'tabulation' && (
              <div className="hidden print:block text-center pb-4 border-b border-slate-300 mb-4">
                <div className="text-lg font-bold text-slate-900">{institute.name}</div>
                <div className="text-xs text-slate-600">{institute.address}</div>
                <div className="text-sm font-bold text-slate-900 mt-2">
                  {tx('Result Summary', 'ফলাফল সারসংক্ষেপ')} — {resultDoc.examTitle}
                </div>
                <div className="text-xs text-slate-600 mt-0.5">
                  {resultDoc.department} · {tx('Class', 'শ্রেণি')} {resultDoc.className} · {resultDoc.shift} ·{' '}
                  {tx('Section', 'শাখা')} {resultDoc.section} · {resultDoc.academicYear}
                </div>
              </div>
            )}

            {/* Single-Row Crisp KPI Summary Strip (Shared for Marksheet & Tabulation) */}
            {(() => {
              const kpi =
                reportView === 'tabulation'
                  ? tabulationStats
                  : resultDoc.summary;
              return (
                <div className="print:hidden bg-white border border-slate-200 rounded-xl px-3.5 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
                  <div className="flex items-center gap-2 min-w-[84px]">
                    <span className="text-xs font-medium text-slate-500">
                      {tx('Appeared', 'মোট')}
                    </span>
                    <span className="text-base sm:text-lg font-bold text-slate-900 tabular-nums">
                      {kpi.totalAppeared.toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="hidden sm:block h-5 w-px bg-slate-200" />
                  <div className="flex items-center gap-2 min-w-[84px]">
                    <span className="text-xs font-medium text-slate-500">
                      {tx('Passed', 'উত্তীর্ণ')}
                    </span>
                    <span className="text-base sm:text-lg font-bold text-emerald-700 tabular-nums">
                      {kpi.passedCount.toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="hidden sm:block h-5 w-px bg-slate-200" />
                  <div className="flex items-center gap-2 min-w-[84px]">
                    <span className="text-xs font-medium text-slate-500">
                      {tx('Failed', 'অনুত্তীর্ণ')}
                    </span>
                    <span className="text-base sm:text-lg font-bold text-rose-700 tabular-nums">
                      {kpi.failedCount.toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="hidden sm:block h-5 w-px bg-slate-200" />
                  <div className="flex items-center gap-2 min-w-[96px]">
                    <span className="text-xs font-medium text-slate-500">
                      {tx('Pass Rate', 'পাসের হার')}
                    </span>
                    <span className="text-base sm:text-lg font-bold text-[#2563eb] tabular-nums">
                      {kpi.passRate}%
                    </span>
                  </div>
                  <div className="hidden sm:block h-5 w-px bg-slate-200" />
                  <div className="flex items-center gap-2 min-w-[96px]">
                    <span className="text-xs font-medium text-slate-500">
                      {tx('Highest', 'সর্বোচ্চ')}
                    </span>
                    <span className="text-base sm:text-lg font-bold text-[#1e3a8a] tabular-nums">
                      {kpi.highestTotal.toLocaleString('en-US')}
                    </span>
                  </div>
                </div>
              );
            })()}

            {reportView === 'marksheet' ? (
              <div className="space-y-3">
                {/* Inline Top-Level Tabbed Design & Signatures Setup Bar */}
                {showPageDesignBar && (
                  <div className="print:hidden bg-slate-50 border border-[#0f4c5c]/25 rounded-xl p-4 shadow-xs">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2">
                        <SlidersHorizontal className="w-4 h-4 text-[#0f4c5c]" />
                        <span className="text-xs font-bold text-slate-900">
                          {tx(
                            'Marksheet Template, Options & Digital Signatures',
                            'মার্কশিট টেমপ্লেট, অপশন ও ডিজিটাল স্বাক্ষর সেটআপ'
                          )}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowPageDesignBar(false)}
                        className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                        aria-label="Close"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {renderDesignControls()}
                  </div>
                )}

                {/* Print Readiness Mini-Strip with Direct Language Switch */}
                <div className="print:hidden bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setStatusFilter((cur) => (cur === 'no-photo' ? 'all' : 'no-photo'))
                      }
                      className={`inline-flex items-center gap-1.5 font-semibold cursor-pointer ${
                        readinessStats.missingPhoto > 0 ? 'text-amber-700 hover:underline' : 'text-emerald-700'
                      }`}
                    >
                      {readinessStats.missingPhoto > 0 ? (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                      ) : (
                        <UserCheck className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {tx('Photos:', 'ছবি:')} {readinessStats.withPhoto}/{readinessStats.total}
                        {readinessStats.missingPhoto > 0
                          ? ` (${readinessStats.missingPhoto} ${tx('missing', 'টি নেই')})`
                          : ''}
                      </span>
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => {
                        setDesignTab('signs');
                        setShowPageDesignBar(true);
                      }}
                      className={`inline-flex items-center gap-1.5 font-semibold cursor-pointer hover:underline ${
                        uploadedAssetCount === 3 ? 'text-emerald-700' : 'text-[#0f4c5c]'
                      }`}
                    >
                      <ImagePlus className="w-4 h-4 shrink-0" />
                      <span>
                        {tx('Signatures & Seal:', 'স্বাক্ষর ও সিল:')} {uploadedAssetCount}/3
                      </span>
                    </button>
                    <span className="text-slate-300">|</span>
                    <span className="text-slate-600 font-medium">
                      {transcriptOpts.template === 'royal'
                        ? tx('Royal Navy', 'রয়্যাল নেভি')
                        : transcriptOpts.template === 'center'
                          ? tx('Center Crest', 'সেন্টার লোগো')
                          : transcriptOpts.template === 'emerald'
                            ? tx('Emerald Heritage', 'এমেরাল্ড হেরিটেজ')
                            : transcriptOpts.template === 'minimal'
                              ? tx('Ink-Saver B&W', 'সাদাকালো মিনিমাল')
                              : transcriptOpts.template === 'modern'
                                ? tx('Modern Clean', 'মডার্ন ক্লিন')
                                : tx('Board Classic', 'বোর্ড ক্লাসিক')}
                      {transcriptOpts.showQr ? ' · QR On' : ''}
                      {transcriptOpts.bwMode ? ' · B&W' : ''}
                      {transcriptOpts.bnDigits ? ` · ${tx('BN Digits', 'বাংলা সংখ্যা')}` : ''}
                    </span>
                    <span className="text-slate-300">|</span>
                    <span
                      className={`font-bold ${
                        resultDoc.published ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {resultDoc.published ? tx('Published', 'প্রকাশিত') : tx('Draft', 'ড্রাফট')}
                    </span>
                  </div>

                  {/* Quick Online QR Sync + Marksheet Language Switch right in the bar */}
                  <div className="flex flex-wrap items-center gap-2 ml-auto">
                    {canEdit && (
                      <button
                        type="button"
                        disabled={Boolean(qrSyncProgress) || getRowsForBulkAction().length === 0}
                        onClick={() => void syncOnlineQrForRows(getRowsForBulkAction(), false)}
                        className="h-8 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
                        title={tx(
                          'Upload selected/filtered marksheets so QR scan opens the exact full marksheet online',
                          'QR স্ক্যান করলে যেন হুবহু পুরো মার্কশিট অনলাইন থেকে দেখায় সেজন্য সিঙ্ক করুন'
                        )}
                      >
                        {qrSyncProgress ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>
                              {tx('Syncing', 'সিঙ্ক হচ্ছে')} {qrSyncProgress.current}/
                              {qrSyncProgress.total}
                            </span>
                          </>
                        ) : (
                          <>
                            <CloudUpload className="w-3.5 h-3.5" />
                            <span>
                              {tx(
                                `Sync QR Online (${getRowsForBulkAction().length})`,
                                `অনলাইন QR সিঙ্ক (${getRowsForBulkAction().length})`
                              )}
                            </span>
                          </>
                        )}
                      </button>
                    )}
                    <div className="inline-flex items-center rounded-lg border border-slate-300 bg-slate-50 p-0.5 h-8">
                      <button
                        type="button"
                        onClick={() => setTranscriptOpts((o) => ({ ...o, transcriptLang: 'en' }))}
                        className={`px-2.5 h-full rounded-md text-xs font-bold cursor-pointer transition-colors ${
                          transcriptOpts.transcriptLang !== 'bn'
                            ? 'bg-[#0f8f7f] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        EN
                      </button>
                      <button
                        type="button"
                        onClick={() => setTranscriptOpts((o) => ({ ...o, transcriptLang: 'bn' }))}
                        className={`px-2.5 h-full rounded-md text-xs font-bold cursor-pointer transition-colors ${
                          transcriptOpts.transcriptLang === 'bn'
                            ? 'bg-[#0f8f7f] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        বাংলা
                      </button>
                    </div>
                  </div>
                </div>

                {/* Student Marksheet List / Cards / Split View Card */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  {/* Search, Roll Range, View Switcher, Quick Filters & Sort Toolbar */}
                  <div className="print:hidden px-4 sm:px-5 py-3.5 border-b border-slate-200 space-y-3">
                    <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
                      <div className="relative flex-1 max-w-2xl">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          ref={searchInputRef}
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && filteredRows.length > 0) {
                              if (marksheetViewMode === 'split') {
                                setSplitStudentId(filteredRows[0].studentId);
                              } else {
                                setSelectedStudentRow(filteredRows[0]);
                              }
                            }
                          }}
                          placeholder={tx(
                            'Search name, roll, ID, "pass", "fail", "A+", or "1-10"...',
                            'নাম, রোল, আইডি, "পাস", "ফেল", "A+" বা "1-10" লিখুন...'
                          )}
                          className="w-full h-10 pl-10 pr-24 text-[13px] text-slate-900 border border-slate-300 rounded-lg bg-slate-50/70 focus:bg-white focus:outline-none focus:border-[#0f4c5c] transition-colors"
                        />
                        {searchQuery ? (
                          <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            title={tx('Clear search', 'সার্চ মুছুন')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        ) : (
                          <span className="hidden sm:inline-block absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono-num text-slate-400">
                            {filteredRows.length}/{resultDoc.rows.length}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {/* Roll Range Filter */}
                        <div className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs">
                          <span className="text-slate-500 font-semibold whitespace-nowrap">
                            {tx('Roll:', 'রোল:')}
                          </span>
                          <input
                            type="number"
                            min={1}
                            value={rollFrom}
                            onChange={(e) => setRollFrom(e.target.value)}
                            placeholder={tx('From', 'হতে')}
                            className="w-12 px-1 py-0.5 text-xs font-mono-num text-slate-800 focus:outline-none"
                          />
                          <span className="text-slate-400">–</span>
                          <input
                            type="number"
                            min={1}
                            value={rollTo}
                            onChange={(e) => setRollTo(e.target.value)}
                            placeholder={tx('To', 'পর্যন্ত')}
                            className="w-12 px-1 py-0.5 text-xs font-mono-num text-slate-800 focus:outline-none"
                          />
                          {(rollFrom || rollTo) && (
                            <button
                              type="button"
                              onClick={() => {
                                setRollFrom('');
                                setRollTo('');
                              }}
                              title={tx('Clear roll range', 'রোল রেঞ্জ বাতিল')}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {/* Sort */}
                        <select
                          value={sortBy}
                          onChange={(e) =>
                            setSortBy(e.target.value as 'roll' | 'merit' | 'total' | 'name')
                          }
                          className="h-9 px-3 text-xs border border-slate-300 rounded-lg bg-white font-medium text-slate-700 focus:outline-none focus:border-[#0f4c5c]"
                        >
                          <option value="roll">{tx('Sort: Roll', 'ক্রম: রোল')}</option>
                          <option value="merit">{tx('Sort: Merit Rank', 'ক্রম: মেধাক্রম')}</option>
                          <option value="total">{tx('Sort: Highest Total', 'ক্রম: সর্বোচ্চ নম্বর')}</option>
                          <option value="name">{tx('Sort: Name (A-Z)', 'ক্রম: নাম (A-Z)')}</option>
                        </select>

                        {/* View Mode Switcher: Table | Cards | Split Preview */}
                        <div className="inline-flex h-9 rounded-lg border border-slate-300 bg-slate-50 p-0.5">
                          <button
                            type="button"
                            onClick={() => setMarksheetViewMode('table')}
                            title={tx('Table View', 'টেবিল ভিউ')}
                            className={`inline-flex items-center gap-1.5 px-2.5 h-full rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                              marksheetViewMode === 'table'
                                ? 'bg-[#0f4c5c] text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <List className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">{tx('Table', 'টেবিল')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setMarksheetViewMode('cards')}
                            title={tx('Photo Cards View', 'কার্ড ভিউ')}
                            className={`inline-flex items-center gap-1.5 px-2.5 h-full rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                              marksheetViewMode === 'cards'
                                ? 'bg-[#0f4c5c] text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <LayoutGrid className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">{tx('Cards', 'কার্ড')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setMarksheetViewMode('split')}
                            title={tx('Split Live Preview', 'স্প্লিট প্রিভিউ')}
                            className={`hidden lg:inline-flex items-center gap-1.5 px-2.5 h-full rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                              marksheetViewMode === 'split'
                                ? 'bg-[#0f4c5c] text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <Columns2 className="w-3.5 h-3.5" />
                            <span>{tx('Split', 'স্প্লিট')}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Quick Status Filter & Interactive Grade Distribution Strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            ['all', tx('All', 'সব'), resultDoc.rows.length],
                            ['passed', tx('Pass', 'পাস'), resultDoc.summary.passedCount],
                            ['failed', tx('Fail', 'ফেল'), resultDoc.summary.failedCount],
                            ['a-plus', 'A+', readinessStats.aPlus],
                            ['no-photo', tx('No Photo', 'ছবি নেই'), readinessStats.missingPhoto],
                          ] as const
                        ).map(([key, label, count]) => {
                          const active = statusFilter === key && !gradeFilter;
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => {
                                setStatusFilter(key);
                                setGradeFilter('');
                              }}
                              className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[#2563eb] border-[#2563eb] text-white'
                                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-[#2563eb]'
                              }`}
                            >
                              {label} <span className="font-mono-num opacity-80">({count})</span>
                            </button>
                          );
                        })}
                        {smartSearch.label && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ecfeff] border border-[#0f4c5c]/30 text-[#0f4c5c] text-xs font-semibold">
                            <span>
                              {tx('Filter:', 'ফিল্টার:')} {smartSearch.label}
                            </span>
                            <button
                              type="button"
                              onClick={() => setSearchQuery('')}
                              className="hover:text-rose-600 cursor-pointer"
                              aria-label={tx('Clear smart filter', 'স্মার্ট ফিল্টার মুছুন')}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        )}
                        {(searchQuery || rollFrom || rollTo || gradeFilter || statusFilter !== 'all') && (
                          <span className="text-xs text-slate-500 font-semibold pl-1">
                            {tx('Showing', 'দেখাচ্ছে')}{' '}
                            <strong className="font-mono-num text-slate-800">{filteredRows.length}</strong>/{resultDoc.rows.length}
                          </span>
                        )}
                      </div>

                      {readinessStats.gradeCounts.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {readinessStats.gradeCounts.map(([grade, count]) => {
                            const active = gradeFilter === grade;
                            return (
                              <button
                                key={grade}
                                type="button"
                                onClick={() => {
                                  setGradeFilter((cur) => (cur === grade ? '' : grade));
                                  setStatusFilter('all');
                                }}
                                className={`px-2.5 py-1 rounded text-xs font-bold border font-mono-num cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-[#0f4c5c] border-[#0f4c5c] text-white'
                                    : grade === 'F'
                                      ? 'bg-rose-50 border-rose-200 text-rose-700 hover:border-rose-400'
                                      : 'bg-white border-slate-200 text-slate-700 hover:border-[#0f4c5c]'
                                }`}
                              >
                                {grade}: {count}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {filteredRows.length === 0 ? (
                    <div className="p-10 text-center text-xs text-slate-500 space-y-2.5">
                      <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                      <div>{tx('No students match the current search or filter.', 'এই সার্চ বা ফিল্টারে কোনো শিক্ষার্থী পাওয়া যায়নি।')}</div>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setRollFrom('');
                          setRollTo('');
                          setStatusFilter('all');
                          setGradeFilter('');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#0f4c5c] text-white text-[11px] font-semibold cursor-pointer hover:bg-[#0c3c49]"
                      >
                        {tx('Reset all filters', 'সব ফিল্টার রিসেট করুন')}
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Mobile Card View (Always shown on small screens) */}
                      <div className="md:hidden print:hidden divide-y divide-slate-100">
                        <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between text-xs">
                          <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={allVisibleSelected}
                              onChange={toggleSelectAllVisible}
                              className="w-4 h-4 rounded accent-[#0f4c5c]"
                            />
                            <span>{tx('Select all visible', 'সবগুলো সিলেক্ট করুন')}</span>
                          </label>
                          <span className="font-mono-num text-slate-500">
                            {selectedVisibleCount}/{filteredRows.length}
                          </span>
                        </div>
                        {filteredRows.map((row) => {
                          const stuRec = getStudentRecord(row);
                          const failedCount = getFailedSubjectCount(row);
                          const shareData = buildShareDataForRow(row);
                          const isChecked = selectedIds.has(row.studentId);
                          const isRowPdfBusy = singleRowPdfId === row.studentId;
                          const isCopied = copiedRowId === row.studentId;
                          const initials = (row.name || 'S')
                            .split(/\s+/)
                            .slice(0, 2)
                            .map((w) => w[0]?.toUpperCase() || '')
                            .join('');
                          return (
                            <div
                              key={row.studentId}
                              className={`p-4 space-y-3 ${isChecked ? 'bg-[#ecfeff]/45' : ''}`}
                            >
                              <div className="flex items-start gap-3">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleSelectRow(row.studentId)}
                                  className="mt-3 w-4 h-4 rounded accent-[#0f4c5c] shrink-0"
                                />
                                <div className="relative shrink-0">
                                  {stuRec?.photoUrl ? (
                                    <img
                                      src={stuRec.photoUrl}
                                      alt={row.name}
                                      className="w-12 h-12 rounded-xl object-cover border border-slate-200"
                                    />
                                  ) : (
                                    <div className="w-12 h-12 rounded-xl bg-slate-100 border border-dashed border-amber-300 flex items-center justify-center text-xs font-bold text-slate-500">
                                      {initials}
                                    </div>
                                  )}
                                  {!stuRec?.photoUrl && (
                                    <span
                                      title={tx('Photo missing', 'ছবি নেই')}
                                      className="w-2.5 h-2.5 rounded-full bg-amber-500 border-2 border-white absolute -top-0.5 -right-0.5"
                                    />
                                  )}
                                </div>
                                <div
                                  className="min-w-0 flex-1 cursor-pointer"
                                  onClick={() => setSelectedStudentRow(row)}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="text-[15px] font-bold text-slate-900 leading-snug truncate">
                                      <span className="font-mono-num text-[#0f4c5c] mr-1.5">
                                        #{row.roll}
                                      </span>
                                      {row.name}
                                    </div>
                                    <span
                                      className={`px-2 py-0.5 rounded-md text-xs font-bold shrink-0 ${
                                        row.passed
                                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                                      }`}
                                    >
                                      {row.passed ? tx('Pass', 'পাস') : tx('Fail', 'ফেল')}
                                    </span>
                                  </div>
                                  <div className="text-xs text-slate-500 font-mono-num mt-0.5">
                                    {row.studentCode} · {row.group}
                                  </div>
                                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-mono-num">
                                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-semibold">
                                      {row.totalObtained}/{row.totalFull}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-blue-50 text-[#1e3a8a] font-bold">
                                      GPA {row.gpa.toFixed(2)}
                                    </span>
                                    <span
                                      className={`px-2 py-0.5 rounded font-bold ${
                                        row.letterGrade === 'F'
                                          ? 'bg-rose-50 text-rose-700'
                                          : 'bg-emerald-50 text-emerald-800'
                                      }`}
                                    >
                                      {row.letterGrade}
                                    </span>
                                    {failedCount > 0 && (
                                      <span className="text-rose-600 font-semibold">
                                        {failedCount} {tx('sub. fail', 'বিষয়ে ফেল')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedStudentRow(row)}
                                  className="flex-1 h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold text-white bg-[#0f4c5c] hover:bg-[#0c3c49] rounded-lg cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>{tx('Preview', 'প্রিভিউ')}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePrintSingleRow(row)}
                                  className="h-9 inline-flex items-center justify-center gap-1 px-3 text-xs font-semibold text-[#0f4c5c] bg-[#ecfeff] border border-[#0f4c5c]/25 hover:bg-[#cffafe] rounded-lg cursor-pointer"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                  <span>{tx('Print', 'প্রিন্ট')}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isRowPdfBusy || Boolean(bulkPdfProgress)}
                                  onClick={() => void exportSingleRowPdf(row, true)}
                                  className="h-9 inline-flex items-center justify-center gap-1 px-3 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer disabled:opacity-50"
                                >
                                  {isRowPdfBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Download className="w-3.5 h-3.5" />
                                  )}
                                  <span>PDF</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyVerifyLink(row)}
                                  title={tx('Copy verify link', 'ভেরিফাই লিংক কপি')}
                                  className="h-9 w-9 inline-flex items-center justify-center text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                                >
                                  {isCopied ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                {shareData && (
                                  <a
                                    href={shareData.whatsappUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Share on WhatsApp"
                                    className="h-9 w-9 inline-flex items-center justify-center text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg"
                                  >
                                    <Share2 className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Desktop Split Live-Preview Mode (lg+) */}
                      {marksheetViewMode === 'split' && (
                        <div className="hidden lg:grid print:hidden grid-cols-12 min-h-[640px]">
                          {/* Left Student Rail */}
                          <div className="col-span-4 xl:col-span-3 border-r border-slate-200 flex flex-col max-h-[820px]">
                            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px]">
                              <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={allVisibleSelected}
                                  onChange={toggleSelectAllVisible}
                                  className="w-3.5 h-3.5 rounded accent-[#0f4c5c]"
                                />
                                <span>{tx('Select all', 'সব সিলেক্ট')}</span>
                              </label>
                              <span className="text-[10px] text-slate-500 font-medium">
                                {tx('Use ↑ ↓ keys', '↑ ↓ চাপুন')}
                              </span>
                            </div>
                            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                              {filteredRows.map((row) => {
                                const stuRec = getStudentRecord(row);
                                const isActive = activeSplitRow?.studentId === row.studentId;
                                const isChecked = selectedIds.has(row.studentId);
                                const initials = (row.name || 'S')
                                  .split(/\s+/)
                                  .slice(0, 2)
                                  .map((w) => w[0]?.toUpperCase() || '')
                                  .join('');
                                return (
                                  <div
                                    key={row.studentId}
                                    onClick={() => setSplitStudentId(row.studentId)}
                                    className={`px-3 py-2.5 flex items-center gap-2.5 cursor-pointer transition-colors border-l-[3px] ${
                                      isActive
                                        ? 'bg-[#ecfeff]/70 border-l-[#0f4c5c]'
                                        : isChecked
                                          ? 'bg-emerald-50/40 border-l-emerald-400 hover:bg-slate-50'
                                          : 'border-l-transparent hover:bg-slate-50'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onClick={(e) => e.stopPropagation()}
                                      onChange={() => toggleSelectRow(row.studentId)}
                                      className="w-3.5 h-3.5 rounded accent-[#0f4c5c] shrink-0 cursor-pointer"
                                    />
                                    <div className="relative shrink-0">
                                      {stuRec?.photoUrl ? (
                                        <img
                                          src={stuRec.photoUrl}
                                          alt={row.name}
                                          className="w-8 h-8 rounded-lg object-cover border border-slate-200"
                                        />
                                      ) : (
                                        <div className="w-8 h-8 rounded-lg bg-slate-100 border border-dashed border-amber-300 flex items-center justify-center text-[10px] font-bold text-slate-500">
                                          {initials}
                                        </div>
                                      )}
                                      {!stuRec?.photoUrl && (
                                        <span className="w-2 h-2 rounded-full bg-amber-500 border border-white absolute -top-0.5 -right-0.5" />
                                      )}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="text-xs font-bold text-slate-900 truncate">
                                          <span className="font-mono-num text-[#0f4c5c] mr-1">
                                            {row.roll}.
                                          </span>
                                          {row.name}
                                        </span>
                                        <span
                                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                            row.letterGrade === 'F'
                                              ? 'bg-rose-50 text-rose-700'
                                              : 'bg-emerald-50 text-emerald-700'
                                          }`}
                                        >
                                          {row.letterGrade}
                                        </span>
                                      </div>
                                      <div className="text-[10px] font-mono-num text-slate-500 flex items-center gap-1.5 mt-0.5">
                                        <span>{row.studentCode}</span>
                                        <span>·</span>
                                        <span>{row.totalObtained}</span>
                                        <span>·</span>
                                        <span className="font-semibold text-[#1e3a8a]">
                                          {row.gpa.toFixed(2)}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          {/* Right Live A4 Preview Pane */}
                          <div className="col-span-8 xl:col-span-9 bg-slate-100/80 flex flex-col max-h-[820px]">
                            {activeSplitRow && (() => {
                              const splitStuRec = getStudentRecord(activeSplitRow);
                              const splitShare = buildShareDataForRow(activeSplitRow);
                              const isSplitPdfBusy = singleRowPdfId === activeSplitRow.studentId;
                              const isSplitCopied = copiedRowId === activeSplitRow.studentId;
                              return (
                                <>
                                  <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0">
                                        <button
                                          type="button"
                                          disabled={activeSplitIndex <= 0}
                                          onClick={() => setSplitStudentId(filteredRows[activeSplitIndex - 1].studentId)}
                                          className="p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-35 cursor-pointer"
                                        >
                                          <ChevronLeft className="w-3.5 h-3.5" />
                                        </button>
                                        <span className="px-2 text-[11px] font-mono-num font-semibold text-slate-700">
                                          {activeSplitIndex + 1}/{filteredRows.length}
                                        </span>
                                        <button
                                          type="button"
                                          disabled={activeSplitIndex >= filteredRows.length - 1}
                                          onClick={() => setSplitStudentId(filteredRows[activeSplitIndex + 1].studentId)}
                                          className="p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-35 cursor-pointer"
                                        >
                                          <ChevronRight className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                      <span className="text-xs font-bold text-slate-900 truncate">
                                        #{activeSplitRow.roll} {activeSplitRow.name}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setSelectedStudentRow(activeSplitRow)}
                                        title={tx('Open Fullscreen / Remarks', 'বড় পর্দায় দেখুন')}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                                      >
                                        <Maximize2 className="w-3.5 h-3.5" />
                                        <span>{tx('Full View', 'বড় ভিউ')}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleCopyVerifyLink(activeSplitRow)}
                                        title={tx('Copy verify link', 'ভেরিফাই লিংক কপি')}
                                        className="p-1.5 text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
                                      >
                                        {isSplitCopied ? (
                                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                                        ) : (
                                          <Copy className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                      {splitShare && (
                                        <a
                                          href={splitShare.whatsappUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          title="Share on WhatsApp"
                                          className="p-1.5 text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg"
                                        >
                                          <Share2 className="w-3.5 h-3.5" />
                                        </a>
                                      )}
                                      <button
                                        type="button"
                                        disabled={isSplitPdfBusy || Boolean(bulkPdfProgress)}
                                        onClick={() => void exportSingleRowPdf(activeSplitRow, true)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-60"
                                      >
                                        {isSplitPdfBusy ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <Download className="w-3.5 h-3.5" />
                                        )}
                                        <span>PDF</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handlePrintSingleRow(activeSplitRow)}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-white bg-[#0f4c5c] hover:bg-[#0c3c49] rounded-lg cursor-pointer"
                                      >
                                        <Printer className="w-3.5 h-3.5" />
                                        <span>{tx('Print', 'প্রিন্ট')}</span>
                                      </button>
                                    </div>
                                  </div>
                                  <div className="flex-1 overflow-auto p-4">
                                    <div className="max-w-[794px] mx-auto shadow-lg rounded-md overflow-hidden bg-white">
                                      <AcademicTranscriptSheet
                                        institute={institute}
                                        resultDoc={resultDoc}
                                        row={activeSplitRow}
                                        student={splitStuRec}
                                        gradeRules={examSetup.gradeRules}
                                        classOrder={masterConfig.classes}
                                        assets={assets}
                                        conduct={conductMap[activeSplitRow.studentId] || ''}
                                        previousTerm={getPreviousTermForStudent(activeSplitRow.studentId)}
                                        forceDesktopLayout
                                        options={{
                                          ...transcriptOpts,
                                          customRemark: customRemarksByStudent[activeSplitRow.studentId] || '',
                                        }}
                                      />
                                    </div>
                                  </div>
                                </>
                              );
                            })()}
                          </div>
                        </div>
                      )}

                      {/* Desktop Photo Card Grid View */}
                      {marksheetViewMode === 'cards' && (
                        <div className="hidden md:block print:hidden p-4 sm:p-5">
                          <div className="flex items-center justify-between mb-3 text-[11px]">
                            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={allVisibleSelected}
                                onChange={toggleSelectAllVisible}
                                className="w-3.5 h-3.5 rounded accent-[#0f4c5c] cursor-pointer"
                              />
                              <span>{tx('Select all visible', 'সবগুলো সিলেক্ট করুন')}</span>
                            </label>
                            <span className="font-mono-num text-slate-500">
                              {filteredRows.length} {tx('students', 'জন শিক্ষার্থী')}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                            {filteredRows.map((row) => {
                              const stuRec = getStudentRecord(row);
                              const failedCount = getFailedSubjectCount(row);
                              const isChecked = selectedIds.has(row.studentId);
                              const isRowPdfBusy = singleRowPdfId === row.studentId;
                              const initials = (row.name || 'S')
                                .split(/\s+/)
                                .slice(0, 2)
                                .map((w) => w[0]?.toUpperCase() || '')
                                .join('');
                              return (
                                <div
                                  key={row.studentId}
                                  className={`rounded-xl border p-3.5 flex flex-col gap-3 transition-all hover:shadow-md ${
                                    isChecked
                                      ? 'border-[#0f4c5c] bg-[#ecfeff]/35 shadow-xs'
                                      : 'border-slate-200 bg-white hover:border-[#0f4c5c]/45'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div
                                      className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1"
                                      onClick={() => setSelectedStudentRow(row)}
                                    >
                                      <div className="relative shrink-0">
                                        {stuRec?.photoUrl ? (
                                          <img
                                            src={stuRec.photoUrl}
                                            alt={row.name}
                                            className="w-12 h-12 rounded-xl object-cover border border-slate-200"
                                          />
                                        ) : (
                                          <div className="w-12 h-12 rounded-xl bg-slate-100 border border-dashed border-amber-300 flex items-center justify-center text-xs font-bold text-slate-500">
                                            {initials}
                                          </div>
                                        )}
                                        {!stuRec?.photoUrl && (
                                          <span
                                            title={tx('Photo missing', 'ছবি নেই')}
                                            className="w-2.5 h-2.5 rounded-full bg-amber-500 border-2 border-white absolute -top-0.5 -right-0.5"
                                          />
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        <div className="text-[10px] font-mono-num font-bold text-[#0f4c5c]">
                                          {tx('Roll', 'রোল')} #{row.roll}
                                          {row.meritPosition > 0 ? ` · #${row.meritPosition} ${tx('Rank', 'মেধা')}` : ''}
                                        </div>
                                        <div className="text-xs font-bold text-slate-900 truncate mt-0.5">
                                          {row.name}
                                        </div>
                                        <div className="text-[10px] font-mono-num text-slate-500 truncate">
                                          {row.studentCode}
                                        </div>
                                      </div>
                                    </div>
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={() => toggleSelectRow(row.studentId)}
                                      className="w-4 h-4 rounded accent-[#0f4c5c] shrink-0 cursor-pointer"
                                    />
                                  </div>

                                  <div className="grid grid-cols-3 gap-1.5 bg-slate-50 border border-slate-100 rounded-lg p-2 text-center">
                                    <div>
                                      <div className="text-[9px] text-slate-500 font-semibold uppercase">
                                        {tx('Marks', 'মোট')}
                                      </div>
                                      <div className="text-xs font-mono-num font-bold text-slate-900">
                                        {row.totalObtained}
                                      </div>
                                    </div>
                                    <div className="border-x border-slate-200">
                                      <div className="text-[9px] text-slate-500 font-semibold uppercase">
                                        {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}
                                      </div>
                                      <div className="text-xs font-mono-num font-bold text-[#1e3a8a]">
                                        {row.gpa.toFixed(2)}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="text-[9px] text-slate-500 font-semibold uppercase">
                                        {tx('Grade', 'গ্রেড')}
                                      </div>
                                      <div
                                        className={`text-xs font-bold ${
                                          row.passed ? 'text-emerald-700' : 'text-rose-700'
                                        }`}
                                      >
                                        {row.letterGrade}
                                      </div>
                                    </div>
                                  </div>

                                  {failedCount > 0 && (
                                    <div className="text-[10px] font-semibold text-rose-600 -mt-1">
                                      {failedCount} {tx('subject(s) failed', 'টি বিষয়ে ফেল')}
                                    </div>
                                  )}

                                  <div className="grid grid-cols-3 gap-1.5 mt-auto">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedStudentRow(row)}
                                      className="inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-semibold text-white bg-[#0f4c5c] hover:bg-[#0c3c49] rounded-lg cursor-pointer"
                                    >
                                      <Eye className="w-3 h-3" />
                                      <span>{tx('View', 'দেখুন')}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handlePrintSingleRow(row)}
                                      className="inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-semibold text-[#0f4c5c] bg-[#ecfeff] border border-[#0f4c5c]/25 hover:bg-[#cffafe] rounded-lg cursor-pointer"
                                    >
                                      <Printer className="w-3 h-3" />
                                      <span>{tx('Print', 'প্রিন্ট')}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isRowPdfBusy || Boolean(bulkPdfProgress)}
                                      onClick={() => void exportSingleRowPdf(row, true)}
                                      className="inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer disabled:opacity-50"
                                    >
                                      {isRowPdfBusy ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Download className="w-3 h-3" />
                                      )}
                                      <span>PDF</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Desktop Table View (shown in 'table' mode, or fallback on md when 'split' is active, and always for print) */}
                      <div
                        className={`${
                          marksheetViewMode === 'table'
                            ? 'hidden md:block'
                            : marksheetViewMode === 'split'
                              ? 'hidden md:block lg:hidden'
                              : 'hidden'
                        } print:block overflow-x-auto`}
                      >
                        <table className="w-full text-left border-collapse text-[13px]">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-xs">
                              <th className="print:hidden py-3 pl-4 pr-2 w-10">
                                <input
                                  type="checkbox"
                                  checked={allVisibleSelected}
                                  onChange={toggleSelectAllVisible}
                                  title={tx('Select all visible', 'সবগুলো সিলেক্ট করুন')}
                                  className="w-4 h-4 rounded accent-[#0f4c5c] cursor-pointer"
                                />
                              </th>
                              <th className="py-3 px-2">{tx('Roll', 'রোল')}</th>
                              <th className="py-3 px-3">{tx('Student', 'শিক্ষার্থী')}</th>
                              <th className="py-3 px-3 text-right">{tx('Total Obtained', 'প্রাপ্ত মোট')}</th>
                              <th className="py-3 px-3 text-right">
                                {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}
                              </th>
                              <th className="py-3 px-3 text-center">{tx('Grade', 'গ্রেড')}</th>
                              <th className="py-3 px-3 text-center">{tx('Rank', 'মেধাক্রম')}</th>
                              <th className="py-3 px-3 text-center">{tx('Result', 'ফলাফল')}</th>
                              <th className="print:hidden py-3 px-4 text-right">
                                {tx('Actions', 'অ্যাকশন')}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredRows.map((row) => {
                              const stuRec = getStudentRecord(row);
                              const failedCount = getFailedSubjectCount(row);
                              const shareData = buildShareDataForRow(row);
                              const isChecked = selectedIds.has(row.studentId);
                              const isRowPdfBusy = singleRowPdfId === row.studentId;
                              const isCopied = copiedRowId === row.studentId;
                              const initials = (row.name || 'S')
                                .split(/\s+/)
                                .slice(0, 2)
                                .map((w) => w[0]?.toUpperCase() || '')
                                .join('');
                              return (
                                <tr
                                  key={row.studentId}
                                  className={`hover:bg-slate-50/80 transition-colors ${
                                    isChecked ? 'bg-[#ecfeff]/45' : ''
                                  }`}
                                >
                                  <td className="print:hidden py-3 pl-4 pr-2">
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={() => toggleSelectRow(row.studentId)}
                                      className="w-4 h-4 rounded accent-[#0f4c5c] cursor-pointer"
                                    />
                                  </td>
                                  <td
                                    onClick={() => setSelectedStudentRow(row)}
                                    className="py-3 px-2 font-mono-num font-bold text-slate-900 cursor-pointer"
                                  >
                                    {row.roll}
                                  </td>
                                  <td
                                    onClick={() => setSelectedStudentRow(row)}
                                    className="py-3 px-3 min-w-[220px] cursor-pointer"
                                  >
                                    <div className="flex items-center gap-3">
                                      <div className="relative shrink-0">
                                        {stuRec?.photoUrl ? (
                                          <img
                                            src={stuRec.photoUrl}
                                            alt={row.name}
                                            className="w-10 h-10 rounded-lg object-cover border border-slate-200"
                                          />
                                        ) : (
                                          <div
                                            title={tx('Photo missing', 'ছবি নেই')}
                                            className="w-10 h-10 rounded-lg bg-slate-100 border border-dashed border-amber-300 flex items-center justify-center text-xs font-bold text-slate-500"
                                          >
                                            {initials}
                                          </div>
                                        )}
                                        {!stuRec?.photoUrl && (
                                          <span
                                            title={tx('Photo missing', 'ছবি নেই')}
                                            className="w-2.5 h-2.5 rounded-full bg-amber-500 border-2 border-white absolute -top-0.5 -right-0.5"
                                          />
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        <div className="font-semibold text-slate-900 truncate hover:text-[#0f4c5c]">
                                          {row.name}
                                        </div>
                                        <div className="text-xs text-slate-500 font-mono-num">
                                          {row.studentCode} · {row.group}
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-3 px-3 text-right font-mono-num font-bold text-slate-900">
                                    {row.totalObtained.toLocaleString('en-US')} /{' '}
                                    {row.totalFull.toLocaleString('en-US')}
                                  </td>
                                  <td className="py-3 px-3 text-right font-mono-num font-bold text-[#1e3a8a]">
                                    {row.gpa.toFixed(2)}
                                  </td>
                                  <td className="py-3 px-3 text-center">
                                    <span
                                      className={`inline-block min-w-[32px] px-2 py-0.5 rounded text-xs font-bold ${
                                        row.letterGrade === 'F'
                                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                          : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                      }`}
                                    >
                                      {row.letterGrade}
                                    </span>
                                  </td>
                                  <td className="py-3 px-3 text-center font-mono-num font-semibold text-slate-700">
                                    {row.meritPosition > 0 ? `#${row.meritPosition}` : '—'}
                                  </td>
                                  <td className="py-3 px-3 text-center">
                                    <div
                                      className={`font-semibold ${
                                        row.passed ? 'text-emerald-700' : 'text-rose-700'
                                      }`}
                                    >
                                      {row.passed ? tx('Pass', 'পাস') : tx('Fail', 'ফেল')}
                                    </div>
                                    {failedCount > 0 && (
                                      <div className="text-[11px] font-semibold text-rose-500">
                                        {failedCount} {tx('sub. fail', 'বিষয়ে ফেল')}
                                      </div>
                                    )}
                                  </td>
                                  <td className="print:hidden py-3 px-4 text-right">
                                    <div className="inline-flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setSelectedStudentRow(row)}
                                        className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-white bg-[#0f4c5c] hover:bg-[#0c3c49] rounded-lg whitespace-nowrap cursor-pointer"
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                        <span>{tx('Preview', 'প্রিভিউ')}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handlePrintSingleRow(row)}
                                        title={tx('Print A4 Marksheet', 'A4 মার্কশিট প্রিন্ট')}
                                        className="h-8 w-8 inline-flex items-center justify-center text-[#0f4c5c] bg-[#ecfeff] border border-[#0f4c5c]/25 hover:bg-[#cffafe] rounded-lg cursor-pointer"
                                      >
                                        <Printer className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isRowPdfBusy || Boolean(bulkPdfProgress)}
                                        onClick={() => void exportSingleRowPdf(row, true)}
                                        title={tx('Download A4 PDF', 'A4 PDF ডাউনলোড')}
                                        className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer disabled:opacity-50"
                                      >
                                        {isRowPdfBusy ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <Download className="w-3.5 h-3.5" />
                                        )}
                                        <span>PDF</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleCopyVerifyLink(row)}
                                        title={tx('Copy verify link', 'ভেরিফাই লিংক কপি')}
                                        className="h-8 w-8 inline-flex items-center justify-center text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
                                      >
                                        {isCopied ? (
                                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                                        ) : (
                                          <Copy className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                      {shareData && (
                                        <a
                                          href={shareData.whatsappUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          title="Share on WhatsApp"
                                          className="h-8 w-8 inline-flex items-center justify-center text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg"
                                        >
                                          <Share2 className="w-3.5 h-3.5" />
                                        </a>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              </div>
            ) : (
              /* Professional Tabulation Sheet (Mobile Grid + Sticky Desktop Table + A4 Landscape Print) */
              <div className="tabulation-print-page bg-white border border-slate-200 rounded-xl overflow-hidden print:border-0 print:rounded-none">
                {/* Official Print-Only A4 Landscape Header */}
                <div className="hidden print:block px-2 pt-1 pb-2.5 border-b-2 border-[#0f4c5c] mb-2.5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      {institute.logoDataUrl && (
                        <img
                          src={institute.logoDataUrl}
                          alt={institute.name}
                          className="w-12 h-12 object-contain shrink-0"
                        />
                      )}
                      <div>
                        <div className="text-base font-extrabold text-[#0f4c5c] leading-tight">
                          {isBnUi && institute.nameBn ? institute.nameBn : institute.name}
                        </div>
                        <div className="text-[10px] text-slate-600 mt-0.5">
                          {institute.address}
                          {institute.code ? ` · ${tx('Code / EIIN', 'কোড / EIIN')}: ${institute.code}` : ''}
                          {institute.phone ? ` · ${tx('Phone', 'ফোন')}: ${institute.phone}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="inline-block px-3 py-0.5 rounded bg-[#0f4c5c] text-white text-[11px] font-bold tracking-wide uppercase">
                        {tx('OFFICIAL TABULATION SHEET', 'অফিসিয়াল ট্যাবুলেশন শিট')}
                      </div>
                      <div className="text-[11px] font-bold text-slate-900 mt-1">
                        {localizeExamTitle(resultDoc.examTitle, isBnUi)} ({resultDoc.academicYear})
                      </div>
                      <div className="text-[10px] text-slate-600">
                        {formatClassShiftLabel(
                          resultDoc.className,
                          resultDoc.shift,
                          resultDoc.section,
                          undefined,
                          isBnUi
                        )}{' '}
                        · {scaleLabel} ·{' '}
                        {tx('Printed:', 'প্রিন্ট:')} {formatDateLocalized(new Date(), isBnUi, false)}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-6 gap-1.5 mt-2 text-center">
                    {[
                      [tx('Appeared', 'অংশগ্রহণকারী'), String(tabulationStats.totalAppeared), 'text-slate-900'],
                      [tx('Passed', 'উত্তীর্ণ'), String(tabulationStats.passedCount), 'text-emerald-700'],
                      [tx('Failed', 'অনুত্তীর্ণ'), String(tabulationStats.failedCount), 'text-rose-700'],
                      ['A+', String(tabulationStats.aPlusCount), 'text-[#0f4c5c]'],
                      [tx('Pass Rate', 'পাসের হার'), `${tabulationStats.passRate}%`, 'text-[#2563eb]'],
                      [tx('Highest', 'সর্বোচ্চ'), String(tabulationStats.highestTotal), 'text-[#1e3a8a]'],
                    ].map(([lbl, val, cls]) => (
                      <div key={lbl} className="border border-slate-300 rounded px-2 py-1 bg-slate-50">
                        <div className="text-[8.5px] font-semibold text-slate-500 uppercase">{lbl}</div>
                        <div className={`text-xs font-extrabold tabular-nums ${cls}`}>{val}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Screen Toolbar: Title + Combine Papers Toggle + Smart Search + Filters + Sort */}
                <div className="print:hidden px-4 sm:px-5 py-3.5 border-b border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-[13px]">
                      <Award className="w-4 h-4 text-[#0f4c5c] shrink-0" />
                      <span className="font-bold text-slate-900">{resultDoc.examTitle}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-600">{scaleLabel}</span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                          resultDoc.published
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        {resultDoc.published ? tx('Published', 'প্রকাশিত') : tx('Draft', 'ড্রাফট')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Combined 1st+2nd Paper Toggle */}
                      <button
                        type="button"
                        onClick={() => setTabCombinePapers((v) => !v)}
                        className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                          tabCombinePapers
                            ? 'bg-[#0f4c5c] border-[#0f4c5c] text-white'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                        }`}
                        title={tx(
                          'Combine 1st and 2nd papers with strict pass rule matching the marksheet',
                          'মার্কশিটের মতো ১ম ও ২য় পত্র একসাথে (Strict Pass Rule সহ) দেখান'
                        )}
                      >
                        <Check className={`w-3.5 h-3.5 ${tabCombinePapers ? 'opacity-100' : 'opacity-30'}`} />
                        <span>
                          {tabCombinePapers
                            ? tx('1st+2nd Combined', '১ম+২য় যুক্ত')
                            : tx('Separate Papers', 'আলাদা পত্র')}
                        </span>
                      </button>

                      {/* Mobile Show/Hide Subject Marks Toggle */}
                      <button
                        type="button"
                        onClick={() => setShowTabSubjectsMobile((v) => !v)}
                        className="md:hidden h-8 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {showTabSubjectsMobile ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>{tx('Hide Subjects', 'বিষয় লুকান')}</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>{tx('Show Subjects', 'বিষয় দেখুন')}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Smart Search + Sort */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="relative flex-1 max-w-xl">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={tx(
                          'Search name, roll, ID, "pass", "fail", "A+", or "1-10"...',
                          'নাম, রোল, আইডি, "পাস", "ফেল", "A+" বা "1-10" লিখুন...'
                        )}
                        className="w-full h-10 pl-10 pr-20 text-[13px] text-slate-900 border border-slate-300 rounded-lg bg-slate-50/70 focus:bg-white focus:outline-none focus:border-[#0f4c5c] transition-colors"
                      />
                      {searchQuery ? (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                          aria-label={tx('Clear search', 'সার্চ মুছুন')}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      ) : (
                        <span className="hidden sm:inline-block absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono-num text-slate-400">
                          {filteredRows.length}/{resultDoc.rows.length}
                        </span>
                      )}
                    </div>

                    <select
                      value={sortBy}
                      onChange={(e) =>
                        setSortBy(e.target.value as 'roll' | 'merit' | 'total' | 'name')
                      }
                      className="h-10 sm:h-9 px-3 text-xs border border-slate-300 rounded-lg bg-white font-semibold text-slate-700 focus:outline-none focus:border-[#0f4c5c]"
                    >
                      <option value="roll">{tx('Sort: Roll', 'ক্রম: রোল')}</option>
                      <option value="merit">{tx('Sort: Merit Rank', 'ক্রম: মেধাক্রম')}</option>
                      <option value="total">{tx('Sort: Highest Total', 'ক্রম: সর্বোচ্চ নম্বর')}</option>
                      <option value="name">{tx('Sort: Name (A-Z)', 'ক্রম: নাম (A-Z)')}</option>
                    </select>
                  </div>

                  {/* Quick Filter Chips & Grade Distribution */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          ['all', tx('All', 'সব'), tabulationStats.totalAppeared],
                          ['passed', tx('Pass', 'পাস'), tabulationStats.passedCount],
                          ['failed', tx('Fail', 'ফেল'), tabulationStats.failedCount],
                          ['a-plus', 'A+', tabulationStats.aPlusCount],
                        ] as const
                      ).map(([key, label, count]) => {
                        const active = statusFilter === key && !gradeFilter;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => {
                              setStatusFilter(key);
                              setGradeFilter('');
                            }}
                            className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#2563eb] border-[#2563eb] text-white'
                                : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-[#2563eb]'
                            }`}
                          >
                            {label} <span className="font-mono-num opacity-80">({count})</span>
                          </button>
                        );
                      })}
                      {smartSearch.label && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ecfeff] border border-[#0f4c5c]/30 text-[#0f4c5c] text-xs font-semibold">
                          <span>
                            {tx('Filter:', 'ফিল্টার:')} {smartSearch.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            className="hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      )}
                    </div>

                    {tabulationStats.gradeCounts.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {tabulationStats.gradeCounts.map(([grade, count]) => {
                          const active = gradeFilter === grade;
                          return (
                            <button
                              key={grade}
                              type="button"
                              onClick={() => {
                                setGradeFilter((cur) => (cur === grade ? '' : grade));
                                setStatusFilter('all');
                              }}
                              className={`px-2.5 py-1 rounded text-xs font-bold border font-mono-num cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[#0f4c5c] border-[#0f4c5c] text-white'
                                  : grade === 'F'
                                    ? 'bg-rose-50 border-rose-200 text-rose-700 hover:border-rose-400'
                                    : 'bg-white border-slate-200 text-slate-700 hover:border-[#0f4c5c]'
                              }`}
                            >
                              {grade}: {count}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {filteredRows.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500 space-y-2">
                    <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto" />
                    <div>{tx('No students match the current search or filter.', 'এই সার্চ বা ফিল্টারে কোনো শিক্ষার্থী পাওয়া যায়নি।')}</div>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setStatusFilter('all');
                        setGradeFilter('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#0f4c5c] text-white text-xs font-semibold cursor-pointer"
                    >
                      {tx('Reset filters', 'ফিল্টার রিসেট করুন')}
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Mobile Card View with Aligned 2-Column Subject Grid */}
                    <div className="md:hidden print:hidden divide-y divide-slate-200">
                      {filteredRows.map((row) => {
                        const meta = tabulationMetaByStudent.get(row.studentId);
                        const effPassed = meta ? meta.passed : row.passed;
                        const effGpa = meta ? meta.gpa : row.gpa;
                        const effGrade = meta ? meta.letterGrade : row.letterGrade;
                        const effRank = meta ? meta.meritPosition : row.meritPosition;
                        const failedCount = meta ? meta.failedCount : getFailedSubjectCount(row);
                        return (
                          <div key={row.studentId} className="p-4 space-y-3">
                            {/* Top Student Info Row */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono-num text-xs font-bold text-[#0f4c5c] shrink-0">
                                    {tx('Roll', 'রোল')} {row.roll}
                                  </span>
                                  <span className="text-[15px] font-bold text-slate-900 truncate">
                                    {row.name}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-500 font-mono-num mt-1">
                                  {row.studentCode} · {row.group}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded-md text-xs font-bold border ${
                                    effPassed
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-rose-50 text-rose-700 border-rose-200'
                                  }`}
                                >
                                  {effPassed ? tx('Pass', 'পাস') : tx('Fail', 'ফেল')}
                                </span>
                                {failedCount > 0 && (
                                  <div className="text-[11px] font-semibold text-rose-600 mt-0.5">
                                    {failedCount} {tx('sub. fail', 'বিষয়ে ফেল')}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Aligned 2-Column Subject Grid */}
                            {showTabSubjectsMobile && (
                              <div className="grid grid-cols-2 gap-1.5">
                                {tabulationColumns.map((col) => {
                                  const cell = meta?.cells[col.key];
                                  if (!cell) return null;
                                  const isFailOrAb = cell.absent || !cell.passed;
                                  return (
                                    <div
                                      key={col.key}
                                      className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs ${
                                        isFailOrAb
                                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                                          : 'bg-slate-50/80 border-slate-200 text-slate-800'
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <div className="font-semibold truncate leading-tight">
                                          {col.shortLabel}
                                          {col.isOptional ? '*' : ''}
                                        </div>
                                        {cell.subText && (
                                          <div className="text-[10px] font-mono-num text-slate-500 leading-tight">
                                            ({cell.subText})
                                          </div>
                                        )}
                                      </div>
                                      <div className="text-right font-mono-num shrink-0 leading-tight">
                                        {cell.absent ? (
                                          <span className="font-bold text-rose-700">AB</span>
                                        ) : (
                                          <>
                                            <span className="font-bold">{cell.total}</span>{' '}
                                            <span
                                              className={`text-[10.5px] font-bold ${
                                                isFailOrAb ? 'text-rose-700' : 'text-slate-500'
                                              }`}
                                            >
                                              {cell.grade}
                                            </span>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Bottom Summary Bar */}
                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-num">
                                <span>
                                  {tx('Total', 'মোট')}:{' '}
                                  <strong className="text-slate-900">
                                    {row.totalObtained.toLocaleString('en-US')}
                                  </strong>
                                </span>
                                <span>
                                  {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}:{' '}
                                  <strong className="text-[#1e3a8a]">
                                    {effGpa.toFixed(2)} ({effGrade})
                                  </strong>
                                </span>
                                {effRank > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-blue-50 text-[#1e3a8a] font-bold text-[11px]">
                                    {tx(`Rank ${effRank}`, `মেধা ${effRank}`)}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => setSelectedStudentRow(row)}
                                className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#0f4c5c] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                <span>{tx('Marksheet', 'মার্কশীট')}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Sticky-Column Table & A4 Landscape Print Grid */}
                    <div className="hidden md:block print:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[12.5px] print:text-[9.5px] border border-slate-200 print:border-slate-500">
                        <thead>
                          <tr className="bg-slate-100 print:bg-slate-100 border-b border-slate-300 print:border-slate-500 text-slate-700 font-bold">
                            <th className="sticky left-0 z-20 print:static bg-slate-100 py-2.5 px-2.5 border-r border-slate-200 print:border-slate-400 text-center w-14">
                              {tx('Roll', 'রোল')}
                            </th>
                            <th className="sticky left-14 z-20 print:static bg-slate-100 py-2.5 px-3 border-r border-slate-300 print:border-slate-400 min-w-[165px] print:min-w-[125px] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] print:shadow-none">
                              {tx('Student', 'শিক্ষার্থী')}
                            </th>
                            {tabulationColumns.map((col) => (
                              <th
                                key={col.key}
                                className="py-2 px-2 text-center whitespace-nowrap border-r border-slate-200 print:border-slate-400 leading-tight"
                                title={`${col.label} (${col.codeLabel} · ${col.fullMarks})`}
                              >
                                <div className="font-bold text-slate-800">
                                  {col.shortLabel}
                                  {col.isOptional ? '*' : ''}
                                </div>
                                <div className="text-[10px] print:text-[8px] font-medium text-slate-500 mt-0.5">
                                  {col.codeLabel} · {col.fullMarks}
                                </div>
                              </th>
                            ))}
                            <th className="py-2.5 px-2.5 text-right border-r border-slate-200 print:border-slate-400 whitespace-nowrap">
                              {tx('Total', 'মোট')}
                            </th>
                            <th className="py-2.5 px-2.5 text-right border-r border-slate-200 print:border-slate-400 whitespace-nowrap">
                              {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}
                            </th>
                            <th className="py-2.5 px-2 text-center border-r border-slate-200 print:border-slate-400 whitespace-nowrap">
                              {tx('Grade', 'গ্রেড')}
                            </th>
                            <th className="py-2.5 px-2 text-center border-r border-slate-200 print:border-slate-400 whitespace-nowrap">
                              {tx('Rank', 'মেধা')}
                            </th>
                            <th className="py-2.5 px-2.5 text-center border-r border-slate-200 print:border-slate-400 whitespace-nowrap">
                              {tx('Result', 'ফলাফল')}
                            </th>
                            <th className="print:hidden py-2.5 px-3 text-right whitespace-nowrap">
                              {tx('Action', 'অ্যাকশন')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 print:divide-slate-400">
                          {filteredRows.map((row, idx) => {
                            const meta = tabulationMetaByStudent.get(row.studentId);
                            const effPassed = meta ? meta.passed : row.passed;
                            const effGpa = meta ? meta.gpa : row.gpa;
                            const effGrade = meta ? meta.letterGrade : row.letterGrade;
                            const effRank = meta ? meta.meritPosition : row.meritPosition;
                            const failedCount = meta ? meta.failedCount : getFailedSubjectCount(row);
                            const rowBg = idx % 2 === 1 ? 'bg-slate-50/55 print:bg-slate-50/60' : 'bg-white';
                            const stickyBg = idx % 2 === 1 ? 'bg-[#f8fafc]' : 'bg-white';
                            return (
                              <tr key={row.studentId} className={`${rowBg} hover:bg-[#ecfeff]/40`}>
                                <td
                                  className={`sticky left-0 z-10 print:static ${stickyBg} py-2.5 print:py-1.5 px-2.5 font-mono-num font-bold text-[#0f4c5c] text-center border-r border-slate-200 print:border-slate-400`}
                                >
                                  {row.roll}
                                </td>
                                <td
                                  className={`sticky left-14 z-10 print:static ${stickyBg} py-2.5 print:py-1.5 px-3 min-w-[165px] print:min-w-[125px] border-r border-slate-300 print:border-slate-400 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] print:shadow-none`}
                                >
                                  <div className="font-semibold text-slate-900 leading-tight">
                                    {row.name}
                                  </div>
                                  <div className="text-[11px] print:text-[8px] text-slate-500 font-mono-num mt-0.5">
                                    {row.studentCode}
                                    {row.group && row.group !== 'Common' ? ` · ${row.group}` : ''}
                                  </div>
                                </td>
                                {tabulationColumns.map((col) => {
                                  const cell = meta?.cells[col.key];
                                  return (
                                    <td
                                      key={col.key}
                                      className={`py-2 print:py-1 px-2 text-center font-mono-num whitespace-nowrap border-r border-slate-200 print:border-slate-400 ${
                                        cell && (cell.absent || !cell.passed)
                                          ? 'bg-rose-50/70 print:bg-rose-50'
                                          : ''
                                      }`}
                                    >
                                      {!cell ? (
                                        <span className="text-slate-300">—</span>
                                      ) : cell.absent ? (
                                        <span className="text-rose-700 font-bold">AB</span>
                                      ) : (
                                        <div className="leading-tight">
                                          <span
                                            className={
                                              cell.passed
                                                ? 'text-slate-900 font-semibold'
                                                : 'text-rose-700 font-bold'
                                            }
                                          >
                                            {cell.total}
                                          </span>{' '}
                                          <span
                                            className={`text-[10.5px] print:text-[8px] font-semibold ${
                                              cell.passed ? 'text-slate-500' : 'text-rose-700'
                                            }`}
                                          >
                                            ({cell.grade})
                                          </span>
                                          {cell.graceApplied ? (
                                            <span className="text-[9px] text-indigo-600 font-semibold ml-0.5">
                                              +{cell.graceApplied}G
                                            </span>
                                          ) : null}
                                          {cell.subText && (
                                            <div className="text-[9.5px] print:text-[7.5px] text-slate-400">
                                              ({cell.subText})
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </td>
                                  );
                                })}
                                <td className="py-2.5 print:py-1.5 px-2.5 text-right font-mono-num font-bold text-slate-900 border-r border-slate-200 print:border-slate-400">
                                  {row.totalObtained.toLocaleString('en-US')}
                                </td>
                                <td className="py-2.5 print:py-1.5 px-2.5 text-right font-mono-num font-bold text-[#1e3a8a] border-r border-slate-200 print:border-slate-400">
                                  {effGpa.toFixed(2)}
                                </td>
                                <td className="py-2.5 print:py-1.5 px-2 text-center border-r border-slate-200 print:border-slate-400">
                                  <span
                                    className={`inline-block min-w-[28px] px-1.5 py-0.5 rounded text-xs print:text-[8.5px] font-bold ${
                                      effGrade === 'F'
                                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                        : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    }`}
                                  >
                                    {effGrade}
                                  </span>
                                </td>
                                <td className="py-2.5 print:py-1.5 px-2 text-center font-mono-num font-bold text-slate-700 border-r border-slate-200 print:border-slate-400">
                                  {effRank > 0 ? effRank : '—'}
                                </td>
                                <td className="py-2.5 print:py-1.5 px-2.5 text-center border-r border-slate-200 print:border-slate-400">
                                  <div
                                    className={`font-bold ${
                                      effPassed ? 'text-emerald-700' : 'text-rose-700'
                                    }`}
                                  >
                                    {effPassed ? tx('Pass', 'পাস') : tx('Fail', 'ফেল')}
                                  </div>
                                  {failedCount > 0 && (
                                    <div className="text-[10px] print:text-[7.5px] font-semibold text-rose-600 leading-tight">
                                      {failedCount} {tx('sub. fail', 'বিষয়ে ফেল')}
                                    </div>
                                  )}
                                </td>
                                <td className="print:hidden py-2.5 px-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedStudentRow(row)}
                                    className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-[#ecfeff] border border-[#0f4c5c]/25 text-[#0f4c5c] hover:bg-[#cffafe] text-xs font-semibold cursor-pointer"
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                    <span>{tx('Marksheet', 'মার্কশীট')}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>

                        {/* Subject-wise Highest / Pass / Fail Summary Footer */}
                        <tfoot className="bg-slate-50 border-t-2 border-slate-300 print:border-slate-500 text-[11px] print:text-[8.5px]">
                          <tr>
                            <td
                              colSpan={2}
                              className="sticky left-0 z-10 print:static bg-slate-50 py-2 px-3 font-bold text-slate-700 border-r border-slate-300 print:border-slate-400"
                            >
                              {tx('Subject Stats (High / P / F)', 'বিষয়ভিত্তিক (সর্বোচ্চ / পাস / ফেল)')}
                            </td>
                            {tabulationColumns.map((col) => {
                              const st = tabulationStats.colStats[col.key];
                              const failAb = st ? st.failed + st.absent : 0;
                              return (
                                <td
                                  key={col.key}
                                  className="py-1.5 px-2 text-center font-mono-num border-r border-slate-200 print:border-slate-400 whitespace-nowrap"
                                >
                                  <div className="font-bold text-[#1e3a8a]">{st ? st.highest : 0}</div>
                                  <div className="text-[10px] print:text-[7.5px]">
                                    <span className="text-emerald-700 font-semibold">
                                      P:{st ? st.passed : 0}
                                    </span>{' '}
                                    <span className={failAb > 0 ? 'text-rose-700 font-semibold' : 'text-slate-400'}>
                                      F:{failAb}
                                    </span>
                                  </div>
                                </td>
                              );
                            })}
                            <td
                              colSpan={5}
                              className="py-2 px-3 text-right font-semibold text-slate-700 border-r border-slate-200 print:border-slate-400"
                            >
                              {tx('Overall Pass Rate:', 'মোট পাসের হার:')}{' '}
                              <span className="text-[#2563eb] font-bold font-mono-num">
                                {tabulationStats.passRate}%
                              </span>{' '}
                              ({tabulationStats.passedCount}/{tabulationStats.totalAppeared})
                            </td>
                            <td className="print:hidden py-2 px-3 text-right text-[10px] text-slate-400">
                              * {tx('4th sub.', '৪র্থ বিষয়')}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Print-Only Official Signature Lines */}
                    <div className="hidden print:grid grid-cols-3 gap-10 mt-8 pt-4 px-4">
                      <div className="text-center">
                        <div className="h-9 flex items-end justify-center mb-1">
                          {assets.teacherSignUrl && (
                            <img
                              src={assets.teacherSignUrl}
                              alt="Class Teacher"
                              className="max-h-9 max-w-[110px] object-contain"
                            />
                          )}
                        </div>
                        <div className="border-t border-slate-600 pt-1 text-[10px] font-bold text-slate-800">
                          {tx('Class Teacher', 'শ্রেণি শিক্ষক')}
                        </div>
                      </div>
                      <div className="text-center">
                        <div className="h-9 flex items-end justify-center mb-1">
                          {assets.controllerSignUrl && (
                            <img
                              src={assets.controllerSignUrl}
                              alt="Exam Controller"
                              className="max-h-9 max-w-[110px] object-contain"
                            />
                          )}
                        </div>
                        <div className="border-t border-slate-600 pt-1 text-[10px] font-bold text-slate-800">
                          {tx('Exam Controller', 'পরীক্ষা নিয়ন্ত্রক')}
                        </div>
                      </div>
                      <div className="text-center">
                        <div className="h-9 flex items-end justify-center gap-2 mb-1">
                          {assets.officialSealUrl && (
                            <img
                              src={assets.officialSealUrl}
                              alt="Seal"
                              className="max-h-9 max-w-[44px] object-contain opacity-90"
                            />
                          )}
                          {assets.principalSignUrl && (
                            <img
                              src={assets.principalSignUrl}
                              alt="Principal"
                              className="max-h-9 max-w-[110px] object-contain"
                            />
                          )}
                        </div>
                        <div className="border-t border-slate-600 pt-1 text-[10px] font-bold text-slate-800">
                          {tx('Principal / Head of Institute', 'অধ্যক্ষ / প্রধান শিক্ষক')}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Printable Individual Academic Transcript / Marksheet Modal */}
      {selectedStudentRow && resultDoc && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/55 print:static print:block print:bg-white flex items-center justify-center p-2 sm:p-4 print:p-0">
          <div className="ip-anim-modal bg-white border border-slate-200 print:border-0 rounded-2xl print:rounded-none max-w-4xl w-full shadow-2xl print:shadow-none max-h-[92dvh] overflow-y-auto print:max-h-none print:overflow-visible my-auto">
            {/* Sticky Modal Header */}
            <div className="print:hidden sticky top-0 z-20 bg-white/95 backdrop-blur-sm px-3.5 sm:px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-bold text-slate-900 truncate">
                  {tx('Academic Transcript / Marksheet', 'একাডেমিক ট্রান্সক্রিপ্ট / মার্কশীট')}
                </span>
                {selectedRowIndex >= 0 && (
                  <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0">
                    <button
                      type="button"
                      disabled={selectedRowIndex <= 0}
                      onClick={() => setSelectedStudentRow(filteredRows[selectedRowIndex - 1])}
                      title={tx('Previous student', 'আগের শিক্ষার্থী')}
                      className="p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-1.5 text-[11px] font-mono-num font-semibold text-slate-700">
                      {selectedRowIndex + 1}/{filteredRows.length}
                    </span>
                    <button
                      type="button"
                      disabled={selectedRowIndex >= filteredRows.length - 1}
                      onClick={() => setSelectedStudentRow(filteredRows[selectedRowIndex + 1])}
                      title={tx('Next student', 'পরের শিক্ষার্থী')}
                      className="p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowCustomizeBar((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                    showCustomizeBar
                      ? 'bg-[#0f4c5c] text-white border-[#0f4c5c]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{tx('Customize', 'কাস্টমাইজ')}</span>
                </button>
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={() => void handleDownloadTranscriptPdf()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {downloadingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">{tx('PDF', 'পিডিএফ')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#0f4c5c] hover:bg-[#0c3c49] rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{tx('Print', 'প্রিন্ট')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStudentRow(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Customization Toolbar (Screen Only) */}
            {showCustomizeBar && (
              <div className="print:hidden bg-slate-50 border-b border-slate-200 px-3.5 sm:px-5 py-3">
                {renderDesignControls({ rowForRemark: selectedStudentRow })}
              </div>
            )}

            {/* Transcript Body */}
            <div className="p-3 sm:p-5 print:p-0">
              <AcademicTranscriptSheet
                sheetRef={transcriptSheetRef}
                institute={institute}
                resultDoc={resultDoc}
                row={selectedStudentRow}
                student={selectedStudentRecord}
                gradeRules={examSetup.gradeRules}
                classOrder={masterConfig.classes}
                assets={assets}
                conduct={conductMap[selectedStudentRow.studentId] || ''}
                previousTerm={getPreviousTermForStudent(selectedStudentRow.studentId)}
                options={{
                  ...transcriptOpts,
                  customRemark: customRemarksByStudent[selectedStudentRow.studentId] || '',
                }}
              />
            </div>

            {/* Bottom Modal Action Bar */}
            <div className="print:hidden flex flex-wrap justify-between items-center gap-2 px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCustomizeBar((v) => !v)}
                  className="text-xs font-semibold text-[#0f4c5c] hover:underline cursor-pointer"
                >
                  {showCustomizeBar
                    ? tx('Hide Customize Options', 'কাস্টমাইজ লুকান')
                    : tx('Customize Layout, QR & Signatures', 'লেআউট, QR ও স্বাক্ষর কাস্টমাইজ করুন')}
                </button>
                {selectedShareData && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleCopyVerifyLink()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
                    >
                      {copiedLink ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {copiedLink
                          ? tx('Copied!', 'কপি হয়েছে!')
                          : tx('Copy Verify Link', 'ভেরিফাই লিংক কপি')}
                      </span>
                    </button>
                    <a
                      href={selectedShareData.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedStudentRow(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  {tx('Close', 'বন্ধ করুন')}
                </button>
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={() => void handleDownloadTranscriptPdf()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {downloadingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{tx('Download PDF', 'PDF ডাউনলোড')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f4c5c] hover:bg-[#0c3c49] rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{tx('Print Marksheet', 'মার্কশীট প্রিন্ট করুন')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sticky Floating Bottom Selection Action Bar */}
      {reportView === 'marksheet' && selectedIds.size > 0 && !selectedStudentRow && resultDoc && (
        <div className="print:hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[94vw]">
          <div className="bg-[#0f4c5c] text-white rounded-2xl shadow-2xl border border-white/15 px-3.5 sm:px-5 py-2.5 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 text-xs">
            <span className="font-bold whitespace-nowrap">
              {tx(
                `${bulkTargetRows.length} selected`,
                `${bulkTargetRows.length} জন নির্বাচিত`
              )}
            </span>
            <span className="hidden sm:inline text-white/30">|</span>
            <button
              type="button"
              onClick={handleBulkPrint}
              disabled={Boolean(bulkPdfProgress)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-[#0f4c5c] hover:bg-slate-100 font-bold cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{tx(`Print (${bulkTargetRows.length})`, `প্রিন্ট (${bulkTargetRows.length})`)}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportAllPdf()}
              disabled={Boolean(bulkPdfProgress)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white font-bold cursor-pointer disabled:opacity-60"
            >
              {bulkPdfProgress ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    {bulkPdfProgress.current}/{bulkPdfProgress.total} PDF
                  </span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>{tx(`PDF (${bulkTargetRows.length})`, `PDF (${bulkTargetRows.length})`)}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-white/85 hover:text-white hover:bg-white/10 font-semibold cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>{tx('Clear', 'বাতিল')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Direct Single-Row Print Container (Table/Card/Split 1-click Print) */}
      {singlePrintRow && resultDoc && (
        <div className="hidden print:block">
          <AcademicTranscriptSheet
            institute={institute}
            resultDoc={resultDoc}
            row={singlePrintRow}
            student={
              studentLookup.byId.get(singlePrintRow.studentId) ||
              studentLookup.byCode.get(singlePrintRow.studentCode.trim().toLowerCase()) ||
              null
            }
            gradeRules={examSetup.gradeRules}
            classOrder={masterConfig.classes}
            assets={assets}
            conduct={conductMap[singlePrintRow.studentId] || ''}
            previousTerm={getPreviousTermForStudent(singlePrintRow.studentId)}
            forceDesktopLayout
            options={{
              ...transcriptOpts,
              customRemark: customRemarksByStudent[singlePrintRow.studentId] || '',
            }}
          />
        </div>
      )}

      {/* Bulk Print Container (Print-Only: One A4 Page Per Student) */}
      {bulkPrintMode && resultDoc && (
        <div className="hidden print:block">
          {bulkTargetRows.map((stuRow, idx) => {
            const stuRec =
              studentLookup.byId.get(stuRow.studentId) ||
              studentLookup.byCode.get(stuRow.studentCode.trim().toLowerCase()) ||
              null;
            return (
              <div
                key={stuRow.studentId}
                style={{
                  pageBreakAfter: idx < bulkTargetRows.length - 1 ? 'always' : 'auto',
                  breakAfter: idx < bulkTargetRows.length - 1 ? 'page' : 'auto',
                }}
              >
                <AcademicTranscriptSheet
                  institute={institute}
                  resultDoc={resultDoc}
                  row={stuRow}
                  student={stuRec}
                  gradeRules={examSetup.gradeRules}
                  classOrder={masterConfig.classes}
                  assets={assets}
                  conduct={conductMap[stuRow.studentId] || ''}
                  previousTerm={getPreviousTermForStudent(stuRow.studentId)}
                  forceDesktopLayout
                  options={{
                    ...transcriptOpts,
                    customRemark: customRemarksByStudent[stuRow.studentId] || '',
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Offscreen Fixed A4 Capture Node for Single & Combined All-Class PDF Export */}
      {bulkCaptureRow && resultDoc && (
        <div
          aria-hidden="true"
          className="fixed left-[-9999px] top-0 bg-white pointer-events-none"
          style={{ width: '794px' }}
        >
          <AcademicTranscriptSheet
            sheetRef={bulkSheetRef}
            institute={institute}
            resultDoc={resultDoc}
            row={bulkCaptureRow}
            student={
              studentLookup.byId.get(bulkCaptureRow.studentId) ||
              studentLookup.byCode.get(bulkCaptureRow.studentCode.trim().toLowerCase()) ||
              null
            }
            gradeRules={examSetup.gradeRules}
            classOrder={masterConfig.classes}
            assets={assets}
            conduct={conductMap[bulkCaptureRow.studentId] || ''}
            previousTerm={getPreviousTermForStudent(bulkCaptureRow.studentId)}
            forceDesktopLayout
            options={{
              ...transcriptOpts,
              customRemark: customRemarksByStudent[bulkCaptureRow.studentId] || '',
            }}
          />
        </div>
      )}
    </div>
  );
};
