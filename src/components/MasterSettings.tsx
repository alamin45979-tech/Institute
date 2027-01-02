import React, { useState } from 'react';
import { X } from 'lucide-react';
import type {
  AcademicMasterPayload,
  CalendarPayload,
  ClassMappingsPayload,
  FeeConfigPayload,
  Institute,
  ScreenId,
  StudentRecord,
  SubjectsPayload,
} from '../types/portal';
import { AcademicCalendarSettings } from './AcademicCalendarSettings';
import { ClassMappingSettings } from './ClassMappingSettings';
import { GeneralConfigSettings } from './GeneralConfigSettings';
import { InstituteSetupSettings } from './InstituteSetupSettings';
import { SubjectSetupSettings } from './SubjectSetupSettings';

export type MasterSettingsMode =
  | 'ms-class-mapping'
  | 'ms-subjects'
  | 'ms-subject-configure'
  | 'ms-fourth-subject-assign'
  | 'ms-irregular-assign'
  | 'ms-irregular-update'
  | 'ms-academic-calendar'
  | 'ms-institute-profile'
  | 'ms-startup'
  | 'ms-general-config';

interface MasterSettingsProps {
  mode: MasterSettingsMode;
  institute: Institute;
  currentUid: string;
  canEdit?: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload;
  subjectsConfig: SubjectsPayload;
  calendarConfig: CalendarPayload;
  feeConfig?: FeeConfigPayload | null;
  students?: StudentRecord[];
  onMasterUpdated: (next: AcademicMasterPayload) => void;
  onMappingsUpdated: (next: ClassMappingsPayload) => void;
  onSubjectsUpdated: (next: SubjectsPayload) => void;
  onCalendarUpdated: (next: CalendarPayload) => void;
  onInstituteUpdated: (patch: Partial<Institute>) => void;
  onNavigate?: (screen: ScreenId) => void;
}

export const MasterSettings: React.FC<MasterSettingsProps> = ({
  mode,
  institute,
  currentUid,
  canEdit = true,
  masterConfig,
  mappingsConfig,
  subjectsConfig,
  calendarConfig,
  feeConfig,
  students = [],
  onMasterUpdated,
  onMappingsUpdated,
  onSubjectsUpdated,
  onCalendarUpdated,
  onInstituteUpdated,
  onNavigate,
}) => {
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 3500);
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`ip-anim-toast p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {mode === 'ms-class-mapping' && (
        <ClassMappingSettings
          instituteId={institute.id}
          currentUid={currentUid}
          canEdit={canEdit}
          masterConfig={masterConfig}
          mappingsConfig={mappingsConfig}
          onMasterUpdated={onMasterUpdated}
          onMappingsUpdated={onMappingsUpdated}
          onToast={showToast}
        />
      )}

      {(mode === 'ms-subjects' ||
        mode === 'ms-subject-configure' ||
        mode === 'ms-fourth-subject-assign' ||
        mode === 'ms-irregular-assign' ||
        mode === 'ms-irregular-update') && (
        <SubjectSetupSettings
          mode={mode}
          instituteId={institute.id}
          currentUid={currentUid}
          canEdit={canEdit}
          masterConfig={masterConfig}
          mappingsConfig={mappingsConfig}
          subjectsConfig={subjectsConfig}
          students={students}
          onSubjectsUpdated={onSubjectsUpdated}
          onToast={showToast}
        />
      )}

      {mode === 'ms-academic-calendar' && (
        <AcademicCalendarSettings
          instituteId={institute.id}
          currentUid={currentUid}
          canEdit={canEdit}
          masterConfig={masterConfig}
          calendarConfig={calendarConfig}
          onCalendarUpdated={onCalendarUpdated}
          onToast={showToast}
        />
      )}

      {(mode === 'ms-institute-profile' || mode === 'ms-startup') && (
        <InstituteSetupSettings
          mode={mode}
          institute={institute}
          currentUid={currentUid}
          canEdit={canEdit}
          masterConfig={masterConfig}
          mappingsConfig={mappingsConfig}
          students={students}
          onMasterUpdated={onMasterUpdated}
          onInstituteUpdated={onInstituteUpdated}
          onGoHrProfile={onNavigate ? () => onNavigate('hr-staff') : undefined}
          onNavigate={onNavigate}
          onToast={showToast}
        />
      )}

      {mode === 'ms-general-config' && (
        <GeneralConfigSettings
          instituteId={institute.id}
          institute={institute}
          feeConfig={feeConfig}
          currentUid={currentUid}
          canEdit={canEdit}
          masterConfig={masterConfig}
          onMasterUpdated={onMasterUpdated}
          onToast={showToast}
        />
      )}
    </div>
  );
};
