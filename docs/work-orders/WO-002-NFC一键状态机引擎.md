# 工单 WO-002：NFC 一键智能状态机引擎（`nfcStateMachine`）

> **难度评级**：L2（比 WO-001 提升一级：涉及状态流转、时间戳计算、防误触防抖与超长计时防呆）  
> **所属里程碑**：M1 核心大脑  
> **前置阅读**：`.clinerules`、`src/domain/types.ts`、`docs/02-数据模型与架构蓝图.md`（第 3 节）

---

## 1. 任务目标

实现「刷 NFC / 手动点击一键触发」的纯状态机引擎，以及配套单元测试。

业务规则（严格遵循 `02-数据模型与架构蓝图.md`）：
给定：
- `nfcCode: string`（触发的 NFC 短码，忽略前后空格与大小写）
- `categories: ActivityCategory[]`（全部活动分类）
- `activeLog: BehaviorLog | undefined`（当前正在进行的计时记录，即 `endTime === null` 的那条，若空闲则为 `undefined`）
- `options`: `{ childId: string; now: Date; source?: BehaviorSource; deviceTag?: string; debounceSeconds?: number; createId?: () => string }`

状态流转逻辑如下：
1. **查找分类**：在**未归档（`isArchived === false`）**的分类中匹配 `nfcCode`（忽略大小写和首尾空格）。若找不到，返回 `action: 'unknown_tag'`，不产生任何新记录。
2. **空闲状态（`activeLog === undefined`）** → **`action: 'started'`**：
   - 新建一条 `startedLog`（`endTime: null`，`durationMinutes: 0`，`date` 为 `now` 对应的本地 `YYYY-MM-DD`，`startTime` 为 `now.toISOString()`，`source` 默认 `'nfc'`，`isEdited: false`）。
3. **进行中 & 刷到同一个分类（`activeLog.categoryId === matchedCategory.id`）**：
   - **防抖保护**：计算 `elapsedSeconds = (now.getTime() - new Date(activeLog.startTime).getTime()) / 1000`。若 `elapsedSeconds >= 0 && elapsedSeconds < debounceSeconds`（默认 `10` 秒），返回 `action: 'ignored_debounce'`，不修改原记录。
   - **正常结束** → **`action: 'stopped'`**：生成结算后的 `stoppedLog`（不直接修改入参 `activeLog`，返回新对象），填入 `endTime: now.toISOString()` 与 `durationMinutes`（按分钟四舍五入，至少为 `1` 分钟，除非 `elapsedSeconds <= 0` 为 `0`）。
4. **进行中 & 刷到另一个分类（`activeLog.categoryId !== matchedCategory.id`）** → **`action: 'switched'`**：
   - 结算上一条记录生成 `stoppedLog`（同上计算 `endTime` 和 `durationMinutes`）；
   - 同时新建下一项分类的 `startedLog`（`startTime: now.toISOString()`，`endTime: null`，`durationMinutes: 0`）。
5. **超长未结束防呆检测函数**：
   - 判断一条正在进行的 `activeLog` 是否超过阈值（默认 `240` 分钟 = 4 小时），用于界面高亮提醒家长“是否忘了刷结束？”。

---

## 2. 允许创建 / 修改的文件（严禁越界！）

只允许新建以下 **2 个文件**，严禁修改 `src/domain/types.ts` 或任何其他文件：
1. **新建** `src/domain/nfcStateMachine.ts`
2. **新建** `src/domain/nfcStateMachine.test.ts`

---

## 3. 必须导出的类型与函数签名

在 `src/domain/nfcStateMachine.ts` 中导出：

```ts
import type {
  ActivityCategory,
  BehaviorLog,
  BehaviorSource,
  NfcTapOutcome,
} from './types';

export interface NfcTapOptions {
  childId: string;
  now: Date;
  source?: BehaviorSource;
  deviceTag?: string;
  /** 防抖阈值（秒），默认 10 */
  debounceSeconds?: number;
  /** 可选 ID 生成器，便于测试固定 ID */
  createId?: () => string;
}

/** 格式化本地日期为 YYYY-MM-DD */
export function formatLocalDate(date: Date): string;

/** 计算两个时间戳之间的持续分钟数（>=0；若 >0 秒且四舍五入为 0，则保底计 1 分钟） */
export function calcDurationMinutes(startIso: string, endDate: Date): number;

/** 处理一次 NFC / 快捷按钮触发，返回状态机流转结果（纯函数，不修改入参） */
export function processNfcTap(
  nfcCode: string,
  categories: ActivityCategory[],
  activeLog: BehaviorLog | undefined,
  options: NfcTapOptions,
): NfcTapOutcome;

/** 检测进行中记录是否超时未结束（默认阈值 240 分钟 = 4 小时） */
export function isActiveLogOverdue(
  activeLog: BehaviorLog | undefined,
  now: Date,
  thresholdMinutes?: number,
): boolean;
```

---

## 4. 单元测试必须覆盖的 8 个场景（写在 `src/domain/nfcStateMachine.test.ts`）

1. **未知标签与已归档分类**：未知 `nfcCode` 或 `isArchived: true` 的分类 → 返回 `unknown_tag`。
2. **大小写与空格容错**：`"  GAME  "` 能正确匹配 `nfcCode: "game"`。
3. **空闲时首次触发**：返回 `started`，校验 `startedLog` 的 `endTime === null`、`durationMinutes === 0`、`source === 'nfc'`、`isEdited === false`。
4. **10 秒内连碰防抖**：同一分类 5 秒后再次触发 → 返回 `ignored_debounce`，不产生 `stoppedLog`。
5. **超过 10 秒同类再碰结束**：同一分类 45 分钟后再次触发 → 返回 `stopped`，校验 `durationMinutes === 45` 且原 `activeLog` 未被原地修改（不可变性）。
6. **不同类无缝切换**：正在“写作业”（已过 30 分钟）时刷“游戏” → 返回 `switched`，同时包含结算后的 `stoppedLog`（30 分钟）和新的 `startedLog`（游戏，`endTime: null`）。
7. **短时记录保底 1 分钟**：运行 20 秒结束时 `durationMinutes === 1`；运行 0 秒或负差值时为 `0`。
8. **超时 4 小时防呆检测**：运行 239 分钟返回 `false`，运行 240 分钟及 241 分钟返回 `true`；已结束记录或 `undefined` 返回 `false`。

---

## 5. 交付要求（零弹窗模式）

- **无需运行任何终端命令**（避免弹窗阻塞），写完以上 2 个文件并自查语法无误后直接汇报完成，由架构师统一运行 `typecheck` 和 `test` 验收。
