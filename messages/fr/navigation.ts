import { navigation as english } from '../en/navigation';
import type { MessageShape } from '@/i18n/message-types';

export const navigation = {
  home: 'Accueil',
  today: 'Aujourd’hui',
  train: 'S’entraîner',
  more: 'Plus',
  moreTitle: 'Plus',
  moreSubtitle: 'Entraînement, compte et préférences.',
  moreTraining: 'Entraînement',
  moreAccount: 'Compte',
  morePreferences: 'Préférences',
  morePrivacy:
    'Aucune analyse, publicité ou suivi. Les photos des machines restent sur cet appareil.',
  history: 'Historique',
  progress: 'Progrès',
  coach: 'Coach',
  chat: 'Chat',
  programs: 'Programmes',
  catalog: 'Catalogue',
  settings: 'Réglages',
  machines: 'Machines',
  sections: 'Sections',
  exit: 'Quitter',
} satisfies MessageShape<typeof english>;
