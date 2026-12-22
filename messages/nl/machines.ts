// Machine Day copy with localized Today card strings; the remaining
// Machine Day catalog still falls back to English.
import { machines as en } from '../en/machines';

export const machines = {
  ...en,
  today: {
    ...en.today,
    eyebrow: 'Trainingslogboek voor machines',
    headline: 'Je laatste set, precies waar je hem achterliet.',
    body: 'Onthoud de zitting, het kussen en de pin van elke machine. Omzeil bezette toestellen zonder een set te verliezen.',
    start: 'Begin met machines',
    resume: 'Onvoltooide circuit hervatten',
    resumeMeta: '{count} van 16 sets opgeslagen · op deze telefoon',
    skipSetup: 'Instellen overslaan',
    otherTraining: 'Andere training',
    walkingDay: 'Wandeldag',
    openWalk: 'Open de wandeling van vandaag',
    walkToday: '{miles} / 1 mijl vandaag',
    pendingSync:
      '{count, plural, one {# item wacht op synchronisatie} other {# items wachten op synchronisatie}}',
    noRequirements: 'Geen lichaamsmaten, foto’s of sportschoolabonnement nodig.',
    illustrationNote: 'Redactionele illustratie voor Repnotch.',
  },
};
