import { navigation as english } from '../en/navigation';
import type { MessageShape } from '@/i18n/message-types';

export const navigation = {
  home: '首页',
  today: '今天',
  train: '训练',
  more: '更多',
  moreTitle: '更多',
  moreSubtitle: '训练、账户与偏好。',
  moreTraining: '训练',
  moreAccount: '账户',
  morePreferences: '偏好',
  morePrivacy: '无分析、无广告、无跟踪。器械照片仅保存在本设备。',
  history: '训练历史',
  progress: '训练进度',
  coach: 'AI 教练',
  chat: '对话',
  programs: '训练计划',
  catalog: '动作库',
  settings: '设置',
  machines: '器械',
  sections: '栏目',
  exit: '退出',
} satisfies MessageShape<typeof english>;
