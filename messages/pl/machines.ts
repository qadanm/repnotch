// Machine Day copy with localized Today card strings; the remaining
// Machine Day catalog still falls back to English.
import { machines as en } from '../en/machines';

export const machines = {
  ...en,
  today: {
    ...en.today,
    eyebrow: 'Dziennik treningu na maszynach',
    headline: 'Ostatnia seria dokładnie tam, gdzie ją zostawiłeś.',
    body: 'Zapamiętaj siedzisko, podkładkę i bolec każdej maszyny. Omijaj zajęty sprzęt bez utraty serii.',
    start: 'Zacznij od maszyn',
    resume: 'Wznów przerwany obwód',
    resumeMeta: '{count} z 16 serii zapisanych · na tym telefonie',
    skipSetup: 'Pomiń konfigurację',
    otherTraining: 'Inny trening',
    walkingDay: 'Dzień spaceru',
    openWalk: 'Otwórz dzisiejszy spacer',
    walkToday: '{miles} / 1 mila dzisiaj',
    pendingSync:
      '{count, plural, one {# element czeka na synchronizację} few {# elementy czekają na synchronizację} many {# elementów czeka na synchronizację} other {# elementu czeka na synchronizację}}',
    noRequirements: 'Nie potrzebujesz pomiarów ciała, zdjęć ani karnetu na siłownię.',
    illustrationNote: 'Ilustracja redakcyjna dla Repnotch.',
  },
};
