// Machine Day copy with localized Today card strings; the remaining
// Machine Day catalog still falls back to English.
import { machines as en } from '../en/machines';

export const machines = {
  ...en,
  today: {
    ...en.today,
    eyebrow: 'Journal d’entraînement sur machines',
    headline: 'Ta dernière série, exactement là où tu l’as laissée.',
    body: 'Retiens l’assise, le coussin et la goupille de chaque machine. Contourne le matériel occupé sans perdre une série.',
    start: 'Commencer avec les machines',
    resume: 'Reprendre le circuit inachevé',
    resumeMeta: '{count} séries sur 16 enregistrées · sur ce téléphone',
    skipSetup: 'Ignorer la configuration',
    otherTraining: 'Autre entraînement',
    walkingDay: 'Jour de marche',
    openWalk: 'Ouvrir la marche du jour',
    walkToday: '{miles} / 1 mile aujourd’hui',
    pendingSync:
      '{count, plural, one {# élément en attente de synchronisation} other {# éléments en attente de synchronisation}}',
    noRequirements: 'Aucune mensuration, photo ni adhésion à une salle requise.',
    illustrationNote: 'Illustration éditoriale pour Repnotch.',
  },
};
