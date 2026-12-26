import type {
  ActivityCategory,
  ChildProfile,
  FixedSchedule,
  PlanBlock,
} from '../../domain/types';

export interface PlanPageProps {
  profile: ChildProfile;
  categories: ActivityCategory[];
  fixedSchedules: FixedSchedule[];
  planBlocks: PlanBlock[];
  onSavePlanBlock: (block: PlanBlock) => Promise<void>;
  onDeletePlanBlock: (id: string) => Promise<void>;
  onShowToast: (msg: string) => void;
}

/**
 * M2 占位组件：将由 WO-005 完整实现
 */
export function PlanPage(_props: PlanPageProps) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 text-sm text-slate-500">
      可控时间规划页即将由 WO-005 实现（可控时间池、计划块排期、占比环形图、一键复制上周）。
    </div>
  );
}
