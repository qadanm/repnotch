import { navigation as english } from '../en/navigation';
import type { MessageShape } from '@/i18n/message-types';

export const navigation = {
  home: 'Ana sayfa',
  today: 'Bugün',
  train: 'Antrenman',
  more: 'Daha',
  moreTitle: 'Daha',
  moreSubtitle: 'Antrenman, hesap ve tercihler.',
  moreTraining: 'Antrenman',
  moreAccount: 'Hesap',
  morePreferences: 'Tercihler',
  morePrivacy: 'Analitik, reklam veya izleme yok. Makine fotoğrafları bu cihazda kalır.',
  history: 'Geçmiş',
  progress: 'İlerleme',
  coach: 'Koç',
  chat: 'Sohbet',
  programs: 'Programlar',
  catalog: 'Katalog',
  settings: 'Ayarlar',
  machines: 'Makineler',
  sections: 'Bölümler',
  exit: 'Çıkış',
} satisfies MessageShape<typeof english>;
