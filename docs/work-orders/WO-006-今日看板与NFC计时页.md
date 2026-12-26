# 工单 WO-006：今日看板与 NFC 实时计时页面（`TodayPage.tsx`）

> **难度评级**：L3（M3 核心首页：每秒实时跳动计时横幅 + 4 小时忘刷提醒 + NFC/手动快捷网格 + 今日「规划 vs 实际」双轨对照 + 事后补录与时间修正弹窗）  
> **所属里程碑**：M3 今日与 NFC  
> **前置阅读**：`.clinerules`、`src/domain/types.ts`、`src/domain/nfcStateMachine.ts`、`src/domain/analytics.ts`、`src/domain/timePool.ts`、`src/ui/utils/dateHelpers.ts`、`src/ui/pages/TodayPage.tsx`

---

## 1. 任务目标

完整实现家长打开 App 第一眼看到的首页——**「今日看板（`src/ui/pages/TodayPage.tsx`）」**，让家长刷 NFC 或单手点一下就能完成实时计时、随时补录修正，并一眼看清今天的「预规划 vs 实际行为」进展。

---

## 2. 允许修改的文件（严禁越界！）

**只允许修改以下 1 个文件**，严禁修改 `App.tsx`、`useTimeCraftData.ts`、`types.ts` 或任何其他文件：
- **修改** `src/ui/pages/TodayPage.tsx`（保持已导出的 `TodayPageProps` 接口与 `TodayPage` 组件名完全不变！）

---

## 3. 必须实现的 4 个核心模块

### 模块 1：顶部「实时计时状态」大横幅卡片
- **当有进行中的记录（`activeLog !== undefined`）时**：
  - 使用 `useEffect` + `window.setInterval(..., 1000)` 实时每秒刷新已持续时间，展示清晰的 `HH:MM:SS` 大号等宽数字（`tabular-nums`）；
  - 展示当前活动名称（带分类主题色圆点）、开始时间（如 `19:05 开始`）、数据来源标签（`NFC 刷卡` / `手动计时`）；
  - **4 小时忘刷防呆预警**：调用 `isActiveLogOverdue(activeLog, now)`，若返回 `true`，在卡片内弹出醒目的琥珀/红色提醒横条：“已连续计时超过 4 小时，是否忘了刷结束？”，附快捷按钮「去修正结束时间」（打开下方修正表单）；
  - 提供醒目的**「结束本次计时」**大按钮：点击直接结束该记录（若有 `nfcCode` 可调用 `onTriggerNfcTap(cat.nfcCode, 'manual')`；若该分类无 `nfcCode` 则用 `calcDurationMinutes(activeLog.startTime, new Date())` 构造已结束对象调用 `onSaveBehaviorLog`）。
- **当空闲（`activeLog === undefined`）时**：
  - 展示今日实时概览：今日日期 + 星期、今日可控总时长（调用 `calculateDailyTimePool`）、今日已完成实际时长、今日当前计划达成率（调用 `calculatePeriodSummary`）。

### 模块 2：一键快捷计时 / 模拟 NFC 按钮网格
- 2 列或 3 列大圆角触控卡片展示所有活跃 `categories`：
  - 正在计时的那一项高亮显示（带主题色边框 + `计时中` 徽标）；
  - 点击卡片：
    - 若该分类有 `nfcCode`：调用 `onTriggerNfcTap(cat.nfcCode, 'manual')`（复用完整状态机：开始 / 结束 / 无缝切换 / 10 秒防抖）；
    - 若该分类无 `nfcCode`（纯手动分类）：手动实现相同逻辑（空闲开始 / 同类结束 / 他类先结算旧记录再新建新记录，并调用 `onSaveBehaviorLog` + `onShowToast`）。

### 模块 3：今日「规划 vs 实际」双轨对照卡片
- 左侧/上方：**今日预规划**（过滤 `planBlocks` 中 `date === today`，按 `startMinute` 升序，显示起止时间、分类色条、标题与规划时长；无规划时给出温和引导“今日暂无预规划，可前往「规划」页安排”）；
- 右侧/下方：**今日实际行为流水**（过滤 `behaviorLogs` 中 `date === today` 且 `endTime !== null`，按 `startTime` 倒序或正序展示：起止时分、分类名、实际时长、来源小标签 `NFC` / `手动` / `补录`、若 `isEdited === true` 显示“已修正”小标，每条右侧有「修正时间」和「删除」按钮）；
- 卡片右上角提供**「+ 补录记录」**按钮。

### 模块 4：事后补录 & 忘刷修正表单（统一弹窗或内联展开面板）
- 支持两种模式：**「补录一条今日记录」** 和 **「修正已有记录（含修正正在超时运行的记录）」**；
- 表单字段：
  - 活动分类选择（从 `categories` 选）；
  - 开始时间（`<input type="time">`）与结束时间（`<input type="time">`），校验结束必须晚于开始；
  - 设备标签（可选，如 `iPad`、`电视`、`书桌`）；
  - 家长备注（可选，如“忘刷结束，手动改回 20:15”）；
- 提交逻辑：
  - 将今日 `today` 与所选 `HH:MM` 组合为准确本地 `Date` 再转 `.toISOString()`；
  - 用 `calcDurationMinutes` 计算 `durationMinutes`；
  - 补录时 `id: generateId('log')`，`source: 'backfill'`，`isEdited: true`；修正已有记录时保留原 `id` 和 `source`，将 `isEdited` 置为 `true`；
  - 调用 `onSaveBehaviorLog(...)` 并关闭表单。

---

## 4. UI 与代码规范红线

1. **Tailwind CSS v4**：只使用标准 Tailwind v4 工具类，严禁建 `tailwind.config.js`。
2. **图标统一**：只从 `lucide-react` 导入图标，**严禁把 `cat.icon` 英文代号直接渲染为文本**！
3. **严格 TypeScript**：0 `any`，0 未使用变量，严格通过 `strict` 与 `noUncheckedIndexedAccess` 检查。
4. **中文文案**：界面全部使用清晰自然的简体中文。

---

## 5. 交付要求（零弹窗模式）

- **无需运行任何终端命令**，写完 `src/ui/pages/TodayPage.tsx` 并自查无语法与类型错误后直接汇报完成，由架构师统一运行 `typecheck`、`build` 并审查！
