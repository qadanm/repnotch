import { navigation as english } from '../en/navigation';
import type { MessageShape } from '@/i18n/message-types';

export const navigation = {
  home: 'Start',
  today: 'Heute',
  train: 'Training',
  more: 'Mehr',
  moreTitle: 'Mehr',
  moreSubtitle: 'Training, Konto und Einstellungen.',
  moreTraining: 'Training',
  moreAccount: 'Konto',
  morePreferences: 'Einstellungen',
  morePrivacy:
    'Keine Analysen, keine Werbung, kein Tracking. Maschinenfotos bleiben auf diesem Gerät.',
  history: 'Verlauf',
  progress: 'Fortschritt',
  coach: 'Coach',
  chat: 'Chat',
  programs: 'Programme',
  catalog: 'Katalog',
  settings: 'Einstellungen',
  machines: 'Geräte',
  sections: 'Bereiche',
  exit: 'Beenden',
} satisfies MessageShape<typeof english>;
