import { navigation as english } from '../en/navigation';
import type { MessageShape } from '@/i18n/message-types';

export const navigation = {
  home: 'Start',
  today: 'Dziś',
  train: 'Trenuj',
  more: 'Więcej',
  moreTitle: 'Więcej',
  moreSubtitle: 'Trening, konto i preferencje.',
  moreTraining: 'Trening',
  moreAccount: 'Konto',
  morePreferences: 'Preferencje',
  morePrivacy: 'Bez analityki, reklam i śledzenia. Zdjęcia maszyn zostają na tym urządzeniu.',
  history: 'Historia',
  progress: 'Postępy',
  coach: 'Trener',
  chat: 'Czat',
  programs: 'Programy',
  catalog: 'Katalog',
  settings: 'Ustawienia',
  machines: 'Maszyny',
  sections: 'Sekcje',
  exit: 'Wyjdź',
} satisfies MessageShape<typeof english>;
