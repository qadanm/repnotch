import { navigation as english } from '../en/navigation';
import type { MessageShape } from '@/i18n/message-types';

export const navigation = {
  home: 'Início',
  today: 'Hoje',
  train: 'Treinar',
  more: 'Mais',
  moreTitle: 'Mais',
  moreSubtitle: 'Treino, conta e preferências.',
  moreTraining: 'Treino',
  moreAccount: 'Conta',
  morePreferences: 'Preferências',
  morePrivacy:
    'Sem análises, anúncios ou rastreamento. As fotos das máquinas ficam neste dispositivo.',
  history: 'Histórico',
  progress: 'Progresso',
  coach: 'Coach',
  chat: 'Chat',
  programs: 'Programas',
  catalog: 'Catálogo',
  settings: 'Configurações',
  machines: 'Máquinas',
  sections: 'Seções',
  exit: 'Sair',
} satisfies MessageShape<typeof english>;
