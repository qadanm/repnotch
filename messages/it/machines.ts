// Machine Day copy with localized Today card strings; the remaining
// Machine Day catalog still falls back to English.
import { machines as en } from '../en/machines';

export const machines = {
  ...en,
  today: {
    ...en.today,
    eyebrow: 'Registro di allenamento alle macchine',
    headline: 'La tua ultima serie, proprio dove l’avevi lasciata.',
    body: 'Ricorda sedile, cuscinetto e perno di ogni macchina. Salta l’attrezzo occupato senza perdere una serie.',
    start: 'Inizia con le macchine',
    resume: 'Riprendi il circuito non finito',
    resumeMeta: '{count} serie su 16 registrate · su questo telefono',
    skipSetup: 'Salta configurazione',
    otherTraining: 'Altro allenamento',
    walkingDay: 'Giorno di camminata',
    openWalk: 'Apri la camminata di oggi',
    walkToday: '{miles} / 1 miglio oggi',
    pendingSync:
      '{count, plural, one {# elemento in attesa di sincronizzazione} other {# elementi in attesa di sincronizzazione}}',
    noRequirements: 'Nessuna misura corporea, foto o iscrizione in palestra richiesta.',
    illustrationNote: 'Illustrazione editoriale per Repnotch.',
  },
};
