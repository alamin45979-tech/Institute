import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  Loader2,
  Printer,
  Search,
  Share2,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { getExamResult, makeResultId, togglePublishExamResult } from '../services/examService';
import { useLanguage } from '../lib/i18n';
import {
  CONDUCT_OPTIONS,
  buildTranscriptSerial,
  buildVerifyUrl,
  compressSignatureImage,
  computeTranscriptVerificationCode,
  loadConductMap,
  loadTranscriptAssets,
  saveConductMap,
  saveTranscriptAssets,
  type ConductRating,
  type TranscriptAssets,
} from '../lib/transcriptUtils';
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
  combinePapers: false,
  bwMode: false,
  bnDigits: false,
  showPrevComparison: true,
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
  const { tx } = useLanguage();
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
  const [selectedStudentRow, setSelectedStudentRow] = useState<ExamStudentTabulationRow | null>(
    null
  );
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [transcriptOpts, setTranscriptOpts] = useState<Omit<TranscriptDisplayOptions, 'customRemark'>>(
    () => loadSavedTranscriptOpts()
  );
  const [customRemarksByStudent, setCustomRemarksByStudent] = useState<Record<string, string>>({});
  const [showCustomizeBar, setShowCustomizeBar] = useState(false);
  const [showSignPanel, setShowSignPanel] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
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
  const bulkCaptureDoneRef = useRef<(() => void) | null>(null);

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

  const handleDownloadTranscriptPdf = async () => {
    if (!selectedStudentRow || !resultDoc || bulkPdfProgress) return;
    setDownloadingPdf(true);
    try {
      const canvas = await renderOffscreenSheetToCanvas(selectedStudentRow, 2);
      if (!canvas) {
        throw new Error(tx('Could not prepare A4 marksheet view.', 'A4 মার্কশীট প্রস্তুত করা যায়নি।'));
      }
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 8;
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
      const safeName = `${selectedStudentRow.roll}_${selectedStudentRow.name}_${resultDoc.examTitle}`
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
      setDownloadingPdf(false);
    }
  };

  const handleBulkPrint = () => {
    if (!resultDoc || filteredRows.length === 0) return;
    setSelectedStudentRow(null);
    setBulkPrintMode(true);
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        window.print();
      }, 150);
    });
  };

  const handleExportAllPdf = async () => {
    if (!resultDoc || filteredRows.length === 0 || bulkPdfProgress) return;
    const rowsToExport = [...filteredRows];
    setFeedback(null);
    setBulkPdfProgress({ current: 0, total: rowsToExport.length });
    try {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 8;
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
      return;
    }
    let cancelled = false;
    setLoading(true);
    setFeedback(null);

    const resultId = makeResultId(selectedExam.id, className, shift, section);
    getExamResult(institute.id, resultId)
      .then((res) => {
        if (!cancelled) {
          setResultDoc(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text:
              err instanceof Error
                ? err.message
                : tx('Unable to load processed result.', 'প্রসেস করা ফলাফল লোড করা যায়নি।'),
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [institute.id, selectedExam, className, shift, section, tx]);

  const filteredRows = useMemo(() => {
    if (!resultDoc) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return resultDoc.rows;
    return resultDoc.rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.studentCode.toLowerCase().includes(q) ||
        r.roll.toLowerCase().includes(q)
    );
  }, [resultDoc, searchQuery]);

  const selectedRowIndex = useMemo(() => {
    if (!selectedStudentRow) return -1;
    return filteredRows.findIndex((r) => r.studentId === selectedStudentRow.studentId);
  }, [filteredRows, selectedStudentRow]);

  const selectedShareData = useMemo(() => {
    if (!selectedStudentRow || !resultDoc) return null;
    const serialNo = buildTranscriptSerial(
      institute.code,
      resultDoc.academicYear,
      selectedStudentRow.studentCode,
      selectedStudentRow.roll,
      selectedStudentRow.studentId
    );
    const verifyCode = computeTranscriptVerificationCode(institute.id, resultDoc, selectedStudentRow);
    const verifyUrl = buildVerifyUrl({
      instituteCode: institute.code,
      instituteName: institute.name,
      serialNo,
      studentName: selectedStudentRow.name,
      studentCode: selectedStudentRow.studentCode,
      roll: selectedStudentRow.roll,
      className: resultDoc.className,
      examTitle: resultDoc.examTitle,
      totalObtained: selectedStudentRow.totalObtained,
      totalFull: selectedStudentRow.totalFull,
      gpa: selectedStudentRow.gpa,
      grade: selectedStudentRow.letterGrade,
      passed: selectedStudentRow.passed,
      verifyCode,
      compact: false,
    });
    const summaryText = [
      `${institute.name}`,
      `${resultDoc.examTitle} (${resultDoc.academicYear})`,
      `Student: ${selectedStudentRow.name} | Roll: ${selectedStudentRow.roll} | ID: ${selectedStudentRow.studentCode}`,
      `Class: ${resultDoc.className} (${resultDoc.section})`,
      `Marks: ${selectedStudentRow.totalObtained}/${selectedStudentRow.totalFull} | GPA: ${selectedStudentRow.gpa.toFixed(2)} | Grade: ${selectedStudentRow.letterGrade}`,
      `Status: ${selectedStudentRow.passed ? 'PASSED' : 'FAILED'}`,
      `Verify: ${verifyUrl}`,
    ].join('\n');
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(summaryText)}`;
    return { serialNo, verifyCode, verifyUrl, whatsappUrl };
  }, [selectedStudentRow, resultDoc, institute.id, institute.code, institute.name]);

  const handleCopyVerifyLink = async () => {
    if (!selectedShareData) return;
    try {
      await navigator.clipboard.writeText(selectedShareData.verifyUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setFeedback({
        type: 'error',
        text: tx('Could not copy verification link.', 'ভেরিফিকেশন লিংক কপি করা যায়নি।'),
      });
    }
  };

  const handleTogglePublish = async () => {
    if (!canEdit || !resultDoc) return;
    setUpdatingPublish(true);
    setFeedback(null);
    try {
      const nextPublished = !resultDoc.published;
      await togglePublishExamResult(institute.id, currentUid, resultDoc.resultId, nextPublished);
      setResultDoc({ ...resultDoc, published: nextPublished });
      setFeedback({
        type: 'success',
        text: nextPublished
          ? tx('Result status marked as Published.', 'ফলাফল প্রকাশিত (Published) হিসেবে চিহ্নিত হয়েছে।')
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
    const subjectHeaders = resultDoc.subjectColumns.map(
      (c) => `${c.subjectCode} ${c.subjectName} (${c.fullMarks})`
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

    const csvRows = resultDoc.rows.map((r) => {
      const subjValues = resultDoc.subjectColumns.map((col) => {
        const sub = r.subjects[col.subjectId];
        if (!sub) return '-';
        if (sub.absent) return 'AB (0)';
        return `${sub.total} (${sub.grade})`;
      });
      return [
        r.roll,
        r.studentCode,
        r.name,
        r.group,
        ...subjValues,
        String(r.totalObtained),
        String(r.totalFull),
        r.gpa.toFixed(2),
        r.letterGrade,
        r.meritPosition > 0 ? String(r.meritPosition) : '-',
        r.passed ? 'Passed' : 'Failed',
      ]
        .map((v) => `"${v.replace(/"/g, '""')}"`)
        .join(',');
    });

    const csv = [headers.join(','), ...csvRows].join('\n');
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
      {/* Main Tabulation View (Hidden in print if individual transcript modal or bulk print mode is active) */}
      <div className={selectedStudentRow || bulkPrintMode ? 'print:hidden space-y-5' : 'space-y-5'}>
        {feedback && (
          <div
            className={`ip-anim-toast print:hidden px-4 py-3 rounded-xl border text-xs flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Header */}
        <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {reportView === 'marksheet'
                ? tx('Student Marksheets & Transcripts', 'শিক্ষার্থীর মার্কশীট ও ট্রান্সক্রিপ্ট')
                : tx('Tabulation Sheet & Marksheets', 'ট্যাবুলেশন শিট ও মার্কশীট')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {tx(
                'Review processed class-section tabulation, export CSV, publish results, and print student transcripts.',
                'প্রসেস করা শ্রেণি-শাখার ফলাফল দেখুন, CSV ডাউনলোড করুন, প্রকাশ করুন এবং শিক্ষার্থীর মার্কশীট প্রিন্ট করুন।'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap max-w-full rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setReportView('tabulation')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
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
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  reportView === 'marksheet'
                    ? 'bg-white text-[#2563eb] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tx('Student Marksheets', 'শিক্ষার্থী মার্কশীট')}
              </button>
            </div>
            {resultDoc && (
              <>
                <button
                  type="button"
                  onClick={exportTabulationCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{tx('Export CSV', 'CSV ডাউনলোড')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{tx('Print Tabulation', 'ট্যাবুলেশন প্রিন্ট')}</span>
                </button>
                <button
                  type="button"
                  disabled={filteredRows.length === 0 || Boolean(bulkPdfProgress)}
                  onClick={handleBulkPrint}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0f4c5c] bg-[#ecfeff] border border-[#0f4c5c]/30 hover:bg-[#cffafe] rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{tx('Print All', 'সব প্রিন্ট')}</span>
                </button>
                <button
                  type="button"
                  disabled={filteredRows.length === 0 || Boolean(bulkPdfProgress)}
                  onClick={() => void handleExportAllPdf()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-60"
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
                      <span>{tx('All PDF', 'সব PDF')}</span>
                    </>
                  )}
                </button>
                {canEdit && (
                  <button
                    type="button"
                    disabled={updatingPublish}
                    onClick={handleTogglePublish}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors disabled:opacity-50 ${
                      resultDoc.published
                        ? 'bg-slate-900 text-white hover:bg-slate-800'
                        : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
                    }`}
                  >
                    {resultDoc.published ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>{tx('Published (Click to Unpublish)', 'প্রকাশিত (আনপাবলিশ করুন)')}</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>{tx('Publish Result', 'ফলাফল প্রকাশ করুন')}</span>
                      </>
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Filter Controls */}
        <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 grid grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="col-span-2 lg:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Examination Term', 'পরীক্ষার নাম')}
            </label>
            <select
              value={selectedExam?.id || ''}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-medium"
            >
              {examOptions.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title} ({ex.academicYear})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Department / Wing', 'বিভাগ / উইং')}
            </label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Class', 'শ্রেণি')}
            </label>
            <select
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {classOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Shift', 'শিফট')}
            </label>
            <select
              value={shift}
              onChange={(e) => setShift(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.shifts.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Section', 'শাখা')}
            </label>
            <select
              value={section}
              onChange={(e) => setSection(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.sections.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>
          </div>
        </div>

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
            {/* Print-Only Header */}
            <div className="hidden print:block text-center pb-4 border-b border-slate-300 mb-4">
              <div className="text-lg font-bold text-slate-900">{institute.name}</div>
              <div className="text-xs text-slate-600">{institute.address}</div>
              <div className="text-sm font-bold text-slate-900 mt-2">
                {tx('Tabulation Sheet', 'ট্যাবুলেশন শিট')} — {resultDoc.examTitle}
              </div>
              <div className="text-xs text-slate-600 mt-0.5">
                {resultDoc.department} · {tx('Class', 'শ্রেণি')} {resultDoc.className} · {resultDoc.shift} ·{' '}
                {tx('Section', 'শাখা')} {resultDoc.section} · {resultDoc.academicYear}
              </div>
            </div>

            {/* Summary KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  {tx('Appeared', 'অংশগ্রহণকারী')}
                </div>
                <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
                  {resultDoc.summary.totalAppeared.toLocaleString('en-US')}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  {tx('Passed', 'উত্তীর্ণ')}
                </div>
                <div className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">
                  {resultDoc.summary.passedCount.toLocaleString('en-US')}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  {tx('Failed', 'অনুত্তীর্ণ')}
                </div>
                <div className="text-xl font-bold text-rose-700 mt-1 tabular-nums">
                  {resultDoc.summary.failedCount.toLocaleString('en-US')}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  {tx('Pass Rate', 'পাসের হার')}
                </div>
                <div className="text-xl font-bold text-[#2563eb] mt-1 tabular-nums">
                  {resultDoc.summary.passRate}%
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1 bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  {tx('Highest Total', 'সর্বোচ্চ নম্বর')}
                </div>
                <div className="text-xl font-bold text-[#1e3a8a] mt-1 tabular-nums">
                  {resultDoc.summary.highestTotal.toLocaleString('en-US')}
                </div>
              </div>
            </div>

            {reportView === 'marksheet' ? (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="print:hidden px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    <FileText className="w-4 h-4 text-[#2563eb]" />
                    <span className="font-bold text-slate-900">
                      {tx('Individual Student Marksheets', 'শিক্ষার্থীভিত্তিক মার্কশীট তালিকা')}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600">{resultDoc.examTitle}</span>
                    <span className="text-slate-400">·</span>
                    <span
                      className={`font-semibold ${
                        resultDoc.published ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {resultDoc.published ? tx('Published', 'প্রকাশিত') : tx('Draft', 'ড্রাফট')}
                    </span>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={tx('Search roll, ID, or name...', 'রোল, আইডি বা নাম খুঁজুন...')}
                      className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#2563eb]"
                    />
                  </div>
                </div>

                <div className="md:hidden print:hidden divide-y divide-slate-100">
                  {filteredRows.map((row) => (
                    <div key={row.studentId} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-slate-100 font-mono-num font-bold text-slate-800">
                              #{row.roll}
                            </span>
                            <span className="font-semibold text-slate-900 truncate">{row.name}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono-num mt-1">
                            {row.studentCode} · {row.group}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold shrink-0 ${
                            row.passed ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {row.passed ? tx('Pass', 'পাস') : tx('Fail', 'ফেল')}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                        <div>
                          <div className="text-slate-500">{tx('Obtained', 'প্রাপ্ত')}</div>
                          <div className="font-mono-num font-bold text-slate-900">
                            {row.totalObtained.toLocaleString('en-US')} / {row.totalFull.toLocaleString('en-US')}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">{resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}</div>
                          <div className="font-mono-num font-bold text-[#1e3a8a]">
                            {row.gpa.toFixed(2)} ({row.letterGrade})
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">{tx('Merit Rank', 'মেধাক্রম')}</div>
                          <div className="font-mono-num font-semibold text-slate-700">
                            {row.meritPosition > 0 ? `#${row.meritPosition}` : '—'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedStudentRow(row)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>{tx('View & Print Marksheet', 'মার্কশীট দেখুন ও প্রিন্ট')}</span>
                      </button>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block print:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-4">{tx('Roll', 'রোল')}</th>
                        <th className="py-2.5 px-3">{tx('Student', 'শিক্ষার্থী')}</th>
                        <th className="py-2.5 px-3 text-right">{tx('Total Obtained', 'প্রাপ্ত মোট')}</th>
                        <th className="py-2.5 px-3 text-right">
                          {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}
                        </th>
                        <th className="py-2.5 px-3 text-center">{tx('Grade', 'গ্রেড')}</th>
                        <th className="py-2.5 px-3 text-center">{tx('Merit Rank', 'মেধাক্রম')}</th>
                        <th className="py-2.5 px-3 text-center">{tx('Result', 'ফলাফল')}</th>
                        <th className="print:hidden py-2.5 px-4 text-right">
                          {tx('Marksheet', 'মার্কশীট')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRows.map((row) => (
                        <tr key={row.studentId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-mono-num font-bold text-slate-900">
                            {row.roll}
                          </td>
                          <td className="py-2.5 px-3 min-w-[180px]">
                            <div className="font-semibold text-slate-900">{row.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono-num">
                              {row.studentCode} · {row.group}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900">
                            {row.totalObtained.toLocaleString('en-US')} /{' '}
                            {row.totalFull.toLocaleString('en-US')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#1e3a8a]">
                            {row.gpa.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-center font-bold text-slate-900">
                            {row.letterGrade}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono-num font-semibold text-slate-700">
                            {row.meritPosition > 0 ? `#${row.meritPosition}` : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span
                              className={`font-semibold ${
                                row.passed ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {row.passed ? tx('Pass', 'পাস') : tx('Fail', 'ফেল')}
                            </span>
                          </td>
                          <td className="print:hidden py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedStudentRow(row)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg whitespace-nowrap"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>{tx('View & Print Marksheet', 'মার্কশীট দেখুন ও প্রিন্ট')}</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              /* Tabulation Table */
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="print:hidden px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    <Award className="w-4 h-4 text-[#2563eb]" />
                    <span className="font-bold text-slate-900">{resultDoc.examTitle}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600">{scaleLabel}</span>
                    <span className="text-slate-400">·</span>
                    <span
                      className={`font-semibold ${
                        resultDoc.published ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {resultDoc.published ? tx('Published', 'প্রকাশিত') : tx('Draft', 'ড্রাফট')}
                    </span>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={tx('Search roll, ID, or name...', 'রোল, আইডি বা নাম খুঁজুন...')}
                      className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#2563eb]"
                    />
                  </div>
                </div>

                <div className="md:hidden print:hidden divide-y divide-slate-100">
                  {filteredRows.map((row) => (
                    <div key={row.studentId} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-slate-100 font-mono-num font-bold text-slate-800">
                              #{row.roll}
                            </span>
                            <span className="font-semibold text-slate-900 truncate">{row.name}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono-num mt-1">
                            {row.studentCode} · {row.group}
                          </div>
                        </div>
                        <span
                          className={`font-semibold shrink-0 ${
                            row.passed ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {row.passed ? tx('Pass', 'পাস') : tx('Fail', 'ফেল')}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {resultDoc.subjectColumns.map((col) => {
                          const sub = row.subjects[col.subjectId];
                          if (!sub) return null;
                          return (
                            <span
                              key={col.subjectId}
                              className={`px-2 py-1 rounded border text-[11px] font-mono-num ${
                                sub.absent || !sub.passed
                                  ? 'bg-rose-50 border-rose-200 text-rose-700 font-semibold'
                                  : 'bg-slate-50 border-slate-200 text-slate-700'
                              }`}
                            >
                              {col.subjectCode}: {sub.absent ? 'AB' : `${sub.total} (${sub.grade})`}
                            </span>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-num">
                          <span>
                            {tx('Total', 'মোট')}: <strong>{row.totalObtained.toLocaleString('en-US')}</strong>
                          </span>
                          <span>
                            {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}:{' '}
                            <strong className="text-[#1e3a8a]">
                              {row.gpa.toFixed(2)} ({row.letterGrade})
                            </strong>
                          </span>
                          {row.meritPosition > 0 && <span>#{row.meritPosition}</span>}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedStudentRow(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-[#2563eb] font-semibold whitespace-nowrap shrink-0"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>{tx('Marksheet', 'মার্কশীট')}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block print:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-3">{tx('Roll', 'রোল')}</th>
                        <th className="py-2.5 px-3">{tx('Student', 'শিক্ষার্থী')}</th>
                        {resultDoc.subjectColumns.map((col) => (
                          <th key={col.subjectId} className="py-2.5 px-3 text-center whitespace-nowrap">
                            <div>{col.subjectCode}</div>
                            <div className="text-[10px] font-normal text-slate-500 max-w-[96px] truncate mx-auto">
                              {col.subjectName}
                            </div>
                          </th>
                        ))}
                        <th className="py-2.5 px-3 text-right">{tx('Total', 'মোট')}</th>
                        <th className="py-2.5 px-3 text-right">
                          {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}
                        </th>
                        <th className="py-2.5 px-3 text-center">{tx('Grade', 'গ্রেড')}</th>
                        <th className="py-2.5 px-3 text-center">{tx('Merit', 'মেধাক্রম')}</th>
                        <th className="py-2.5 px-3 text-center">{tx('Result', 'ফলাফল')}</th>
                        <th className="print:hidden py-2.5 px-3 text-right">
                          {tx('Transcript', 'মার্কশীট')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRows.map((row) => (
                        <tr key={row.studentId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono-num font-bold text-slate-900">
                            {row.roll}
                          </td>
                          <td className="py-2.5 px-3 min-w-[160px]">
                            <div className="font-semibold text-slate-900">{row.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono-num">
                              {row.studentCode} · {row.group}
                            </div>
                          </td>
                          {resultDoc.subjectColumns.map((col) => {
                            const sub = row.subjects[col.subjectId];
                            return (
                              <td
                                key={col.subjectId}
                                className="py-2.5 px-3 text-center font-mono-num whitespace-nowrap"
                              >
                                {!sub ? (
                                  <span className="text-slate-300">—</span>
                                ) : sub.absent ? (
                                  <span className="text-rose-700 font-semibold">AB</span>
                                ) : (
                                  <span
                                    className={
                                      sub.passed ? 'text-slate-800' : 'text-rose-700 font-semibold'
                                    }
                                  >
                                    {sub.total}{' '}
                                    <span className="text-[10px] text-slate-500">({sub.grade})</span>
                                    {sub.graceApplied ? (
                                      <span className="text-[9px] text-indigo-600 font-semibold ml-0.5">
                                        +{sub.graceApplied}G
                                      </span>
                                    ) : null}
                                  </span>
                                )}
                              </td>
                            );
                          })}
                          <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900">
                            {row.totalObtained.toLocaleString('en-US')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#1e3a8a]">
                            {row.gpa.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-center font-bold text-slate-900">
                            {row.letterGrade}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono-num font-semibold text-slate-700">
                            {row.meritPosition > 0 ? `#${row.meritPosition}` : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span
                              className={`font-semibold ${
                                row.passed ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {row.passed ? tx('Pass', 'পাস') : tx('Fail', 'ফেল')}
                            </span>
                          </td>
                          <td className="print:hidden py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedStudentRow(row)}
                              className="inline-flex items-center gap-1 text-[#2563eb] hover:underline font-semibold whitespace-nowrap"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>{tx('Marksheet', 'মার্কশীট')}</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Printable Individual Academic Transcript / Marksheet Modal */}
      {selectedStudentRow && resultDoc && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/55 print:static print:bg-white flex items-center justify-center p-2 sm:p-4 print:p-0">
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
              <div className="print:hidden bg-slate-50 border-b border-slate-200 px-3.5 sm:px-5 py-3 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setTranscriptOpts((o) => ({ ...o, template: 'classic' }))}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        transcriptOpts.template === 'classic'
                          ? 'bg-[#0f4c5c] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tx('Board Classic', 'বোর্ড ক্লাসিক')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTranscriptOpts((o) => ({ ...o, template: 'modern' }))}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        transcriptOpts.template === 'modern'
                          ? 'bg-[#0f4c5c] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tx('Modern Clean', 'মডার্ন ক্লিন')}
                    </button>
                  </div>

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
                      ['combinePapers', tx('Combine Papers', '১ম+২য় পত্র')],
                      ['showPrevComparison', tx('Prev Term', 'পূর্ববর্তী তুলনা')],
                      ['bwMode', tx('B&W Print', 'সাদাকালো')],
                      ['bnDigits', tx('বাংলা সংখ্যা', 'বাংলা সংখ্যা')],
                    ] as const
                  ).map(([key, label]) => {
                    const active = transcriptOpts[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() =>
                          setTranscriptOpts((o) => ({ ...o, [key]: !o[key] }))
                        }
                        className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold cursor-pointer transition-colors ${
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

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
                  <div className="sm:col-span-2 flex items-center gap-2">
                    <label className="text-[11px] font-semibold text-slate-700 shrink-0">
                      {tx('Custom Remark:', 'কাস্টম মন্তব্য:')}
                    </label>
                    <input
                      type="text"
                      value={customRemarksByStudent[selectedStudentRow.studentId] || ''}
                      onChange={(e) =>
                        setCustomRemarksByStudent((prev) => ({
                          ...prev,
                          [selectedStudentRow.studentId]: e.target.value,
                        }))
                      }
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
                      value={conductMap[selectedStudentRow.studentId] || ''}
                      onChange={(e) =>
                        handleConductChange(
                          selectedStudentRow.studentId,
                          e.target.value as ConductRating
                        )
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

                {/* Collapsible Digital Signature & Official Seal Upload Panel */}
                <div className="pt-1 border-t border-slate-200/80">
                  <button
                    type="button"
                    onClick={() => setShowSignPanel((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0f4c5c] hover:underline cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>
                      {showSignPanel
                        ? tx('Hide Signatures & Official Seal Upload', 'স্বাক্ষর ও সিল আপলোড লুকান')
                        : tx('Upload Digital Signatures & Official Seal', 'ডিজিটাল স্বাক্ষর ও অফিসিয়াল সিল আপলোড করুন')}
                    </span>
                  </button>

                  {showSignPanel && (
                    <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(
                        [
                          ['teacherSignUrl', tx('Class Teacher', 'শ্রেণি শিক্ষক')],
                          ['controllerSignUrl', tx('Controller of Exams', 'পরীক্ষা নিয়ন্ত্রক')],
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
                </div>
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

      {/* Bulk Print Container (Print-Only: One A4 Page Per Student) */}
      {bulkPrintMode && resultDoc && (
        <div className="hidden print:block">
          {filteredRows.map((stuRow, idx) => {
            const stuRec =
              studentLookup.byId.get(stuRow.studentId) ||
              studentLookup.byCode.get(stuRow.studentCode.trim().toLowerCase()) ||
              null;
            return (
              <div
                key={stuRow.studentId}
                style={{
                  pageBreakAfter: idx < filteredRows.length - 1 ? 'always' : 'auto',
                  breakAfter: idx < filteredRows.length - 1 ? 'page' : 'auto',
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
