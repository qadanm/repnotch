// Machine Day copy with localized Today card strings; the remaining
// Machine Day catalog still falls back to English.
import { machines as en } from '../en/machines';

export const machines = {
  ...en,
  today: {
    ...en.today,
    eyebrow: 'Trainingstagebuch für Maschinen',
    headline: 'Dein letzter Satz, genau dort, wo du aufgehört hast.',
    body: 'Merke dir Sitz, Polster und Stecker für jede Maschine. Umgehe belegte Geräte, ohne einen Satz zu verlieren.',
    start: 'Mit Maschinen starten',
    resume: 'Unterbrochenen Durchgang fortsetzen',
    resumeMeta: '{count} von 16 Sätzen gespeichert · auf diesem Telefon',
    skipSetup: 'Einrichtung überspringen',
    otherTraining: 'Anderes Training',
    walkingDay: 'Gehtag',
    openWalk: 'Heutigen Spaziergang öffnen',
    walkToday: '{miles} / 1 Meile heute',
    pendingSync:
      '{count, plural, one {# Eintrag wartet auf Synchronisierung} other {# Einträge warten auf Synchronisierung}}',
    noRequirements: 'Keine Körpermaße, Fotos oder Fitnessstudio-Mitgliedschaft nötig.',
    illustrationNote: 'Redaktionelle Illustration für Repnotch.',
  },
};
