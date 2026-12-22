import { navigation as english } from '../en/navigation';
import type { MessageShape } from '@/i18n/message-types';

export const navigation = {
  home: 'Home',
  today: 'Oggi',
  train: 'Allenati',
  more: 'Altro',
  moreTitle: 'Altro',
  moreSubtitle: 'Allenamento, account e preferenze.',
  moreTraining: 'Allenamento',
  moreAccount: 'Account',
  morePreferences: 'Preferenze',
  morePrivacy:
    'Nessuna analisi, pubblicità o tracciamento. Le foto delle macchine restano su questo dispositivo.',
  history: 'Storico',
  progress: 'Progressi',
  coach: 'Coach',
  chat: 'Chat',
  programs: 'Programmi',
  catalog: 'Catalogo',
  settings: 'Impostazioni',
  machines: 'Macchine',
  sections: 'Sezioni',
  exit: 'Esci',
} satisfies MessageShape<typeof english>;
