// Machine Day copy with localized Today card strings; the remaining
// Machine Day catalog still falls back to English.
import { machines as en } from '../en/machines';

export const machines = {
  ...en,
  today: {
    ...en.today,
    eyebrow: 'Дневник тренировок на тренажёрах',
    headline: 'Последний подход — ровно там, где вы его оставили.',
    body: 'Запоминайте сиденье, валик и штырь каждой машины. Обходите занятый тренажёр, не теряя подход.',
    start: 'Начать с тренажёров',
    resume: 'Продолжить незавершённый круг',
    resumeMeta: 'Записано {count} из 16 подходов · на этом телефоне',
    skipSetup: 'Пропустить настройку',
    otherTraining: 'Другие тренировки',
    walkingDay: 'День ходьбы',
    openWalk: 'Открыть сегодняшнюю прогулку',
    walkToday: '{miles} / 1 миля сегодня',
    pendingSync:
      '{count, plural, one {# элемент ждёт синхронизации} few {# элемента ждут синхронизации} many {# элементов ждут синхронизации} other {# элемента ждёт синхронизации}}',
    noRequirements: 'Не нужны замеры тела, фото или абонемент в зал.',
    illustrationNote: 'Редакционная иллюстрация для Repnotch.',
  },
};
