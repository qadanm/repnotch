import { navigation as english } from '../en/navigation';
import type { MessageShape } from '@/i18n/message-types';

export const navigation = {
  home: 'Home',
  today: 'Vandaag',
  train: 'Trainen',
  more: 'Meer',
  moreTitle: 'Meer',
  moreSubtitle: 'Training, account en voorkeuren.',
  moreTraining: 'Training',
  moreAccount: 'Account',
  morePreferences: 'Voorkeuren',
  morePrivacy: 'Geen analytics, advertenties of tracking. Machinefoto’s blijven op dit apparaat.',
  history: 'Geschiedenis',
  progress: 'Voortgang',
  coach: 'Coach',
  chat: 'Chat',
  programs: "Programma's",
  catalog: 'Catalogus',
  settings: 'Instellingen',
  machines: 'Machines',
  sections: 'Secties',
  exit: 'Afsluiten',
} satisfies MessageShape<typeof english>;
