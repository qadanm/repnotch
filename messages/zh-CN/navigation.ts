import { navigation as english } from '../en/navigation';
import type { MessageShape } from '@/i18n/message-types';

export const navigation = {
  home: '首页',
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
