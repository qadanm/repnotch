// Machine Day copy. Most strings still fall back to the English catalog;
// plural messages use Chinese categories while keeping the same ICU arguments.
import { machines as en } from '../en/machines';

export const machines = {
  ...en,
  header: {
    ...en.header,
    partialNote: '{count, plural, other {本周有 # 次未完成训练，不计入完整训练日}}',
    missingWalkNote: '{count, plural, other {有 # 次步行没有距离记录，未计入里程}}',
  },
  setup: {
    ...en.setup,
    duplicatePins: '每个配重插销只列一次，请删除重复值。',
    pins: '实际配重插销重量（磅，可选）',
  },
  status: {
    ...en.status,
    queued: '{count, plural, other {# 项等待同步}}',
  },
  health: {
    ...en.health,
    overlapTitle: '{count, plural, other {有 # 次导入的步行可能与你手动记录的步行重叠}}',
    overlapsSkipped: '{count, plural, other {已跳过 # 次重叠的步行}}',
  },
  today: {
    ...en.today,
    eyebrow: '器械训练日志',
    headline: '上次的那组，就停在你离开的地方。',
    body: '记住每台器械的座椅、靠垫和插销位置。遇到器械被占用时绕开，也不丢一组。',
    start: '从器械开始',
    resume: '继续未完成的循环',
    resumeMeta: '已记录 {count}/16 组 · 保存在本机',
    skipSetup: '跳过设置',
    otherTraining: '其他训练',
    walkingDay: '步行日',
    openWalk: '打开今天的步行',
    walkToday: '今天 {miles} / 1 英里',
    pendingSync: '{count, plural, other {# 项等待同步}}',
    noRequirements: '无需身体数据、照片或健身房会员。',
    illustrationNote: 'Repnotch 编辑插图。',
    needsAttention: '{count, plural, other {# 项需要处理}}',
  },
  sync: {
    ...en.sync,
    actionRequired: '{count, plural, other {# 项需要处理}}',
  },
  machineProgress: {
    ...en.machineProgress,
    option: '{name} · {sets, plural, other {# 组}}',
    totalSets: '{count, plural, other {已记录 # 组}}',
    unknownName: '未识别器械 · {exercise}',
    unknownHint: '没有精确器械身份的旧记录会单独保留，不用于建议起始重量。',
    unknownOption: '{name} · {sets, plural, other {# 组}}（未知器械身份）',
  },
};
