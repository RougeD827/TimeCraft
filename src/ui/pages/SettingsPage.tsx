import type {
  ActivityCategory,
  ChildProfile,
  FixedSchedule,
} from '../../domain/types';

export interface SettingsPageProps {
  profile: ChildProfile;
  allCategories: ActivityCategory[];
  fixedSchedules: FixedSchedule[];
  onSaveProfile: (profile: ChildProfile) => Promise<void>;
  onSaveCategory: (category: ActivityCategory) => Promise<void>;
  onSaveFixedSchedule: (schedule: FixedSchedule) => Promise<void>;
  onDeleteFixedSchedule: (id: string) => Promise<void>;
  onExportBackup: () => Promise<void>;
  onImportBackupFile: (file: File) => Promise<void>;
  onShowToast: (msg: string) => void;
}

/**
 * M2 占位组件：将由 WO-004 完整实现
 */
export function SettingsPage(_props: SettingsPageProps) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 text-sm text-slate-500">
      设置中心页面即将由 WO-004 实现（档案、硬性时间模板、活动分类与 NFC 管理、JSON 备份恢复）。
    </div>
  );
}
