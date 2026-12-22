// Machine Day copy with localized Today card strings; the remaining
// Machine Day catalog still falls back to English.
import { machines as en } from '../en/machines';

export const machines = {
  ...en,
  today: {
    ...en.today,
    eyebrow: 'Registro de entrenamiento en máquinas',
    headline: 'Tu última serie, justo donde la dejaste.',
    body: 'Recuerda el asiento, la almohadilla y el pasador de cada máquina. Esquiva el equipo ocupado sin perder una serie.',
    start: 'Empezar con máquinas',
    resume: 'Retomar el circuito sin terminar',
    resumeMeta: '{count} de 16 series registradas · guardado en este teléfono',
    skipSetup: 'Omitir configuración',
    otherTraining: 'Otro entrenamiento',
    walkingDay: 'Día de caminata',
    openWalk: 'Abrir la caminata de hoy',
    walkToday: '{miles} / 1 milla hoy',
    pendingSync:
      '{count, plural, one {# elemento esperando sincronización} other {# elementos esperando sincronización}}',
    noRequirements: 'No necesitas medidas corporales, fotos ni membresía de gimnasio.',
    illustrationNote: 'Ilustración editorial para Repnotch.',
  },
};
