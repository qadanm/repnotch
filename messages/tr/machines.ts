// Machine Day copy with localized Today card strings; the remaining
// Machine Day catalog still falls back to English.
import { machines as en } from '../en/machines';

export const machines = {
  ...en,
  today: {
    ...en.today,
    eyebrow: 'Makine antrenman günlüğü',
    headline: 'Son setiniz, tam bıraktığınız yerde.',
    body: 'Her makinenin oturağını, yastığını ve pimini hatırlayın. Dolu ekipmanı atlayın, setinizi kaybetmeyin.',
    start: 'Makinelerle başla',
    resume: 'Yarım kalan turu sürdür',
    resumeMeta: '16 setten {count} tanesi kaydedildi · bu telefonda',
    skipSetup: 'Kurulumu atla',
    otherTraining: 'Diğer antrenman',
    walkingDay: 'Yürüyüş günü',
    openWalk: 'Bugünkü yürüyüşü aç',
    walkToday: 'Bugün {miles} / 1 mil',
    pendingSync:
      '{count, plural, one {# öğe eşitlenmeyi bekliyor} other {# öğe eşitlenmeyi bekliyor}}',
    noRequirements: 'Vücut ölçüsü, fotoğraf veya spor salonu üyeliği gerekmez.',
    illustrationNote: 'Repnotch için editoryal illüstrasyon.',
  },
};
