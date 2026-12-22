import { navigation as english } from '../en/navigation';
import type { MessageShape } from '@/i18n/message-types';

export const navigation = {
  home: 'Главная',
  today: 'Сегодня',
  train: 'Тренировка',
  more: 'Ещё',
  moreTitle: 'Ещё',
  moreSubtitle: 'Тренировки, аккаунт и настройки.',
  moreTraining: 'Тренировки',
  moreAccount: 'Аккаунт',
  morePreferences: 'Настройки',
  morePrivacy:
    'Без аналитики, рекламы и отслеживания. Фото тренажёров остаются на этом устройстве.',
  history: 'История',
  progress: 'Прогресс',
  coach: 'Тренер',
  chat: 'Чат',
  programs: 'Программы',
  catalog: 'Упражнения',
  settings: 'Настройки',
  machines: 'Тренажёры',
  sections: 'Разделы',
  exit: 'Выйти',
} satisfies MessageShape<typeof english>;
