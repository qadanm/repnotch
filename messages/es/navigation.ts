import { navigation as english } from '../en/navigation';
import type { MessageShape } from '@/i18n/message-types';

export const navigation = {
  home: 'Inicio',
  today: 'Hoy',
  train: 'Entrenar',
  more: 'Más',
  moreTitle: 'Más',
  moreSubtitle: 'Entrenamiento, cuenta y preferencias.',
  moreTraining: 'Entrenamiento',
  moreAccount: 'Cuenta',
  morePreferences: 'Preferencias',
  morePrivacy:
    'Sin analíticas, anuncios ni rastreo. Las fotos de máquinas se quedan en este dispositivo.',
  history: 'Historial',
  progress: 'Progreso',
  coach: 'Coach',
  chat: 'Chat',
  programs: 'Programas',
  catalog: 'Catálogo',
  settings: 'Ajustes',
  machines: 'Máquinas',
  sections: 'Secciones',
  exit: 'Salir',
} satisfies MessageShape<typeof english>;
