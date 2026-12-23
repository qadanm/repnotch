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
    offPlanTitle: 'Brak zaplanowanego treningu na maszynach',
    offPlanBody:
      'Rozpocznij obwód maszynowy na całe ciało, kiedy chcesz. Cardio jest opcjonalne i osobne.',
    weekMachineSummary: '{full} z {target} treningów',
    weekMachineNoTarget: '{full} treningów',
    startMachine: 'Rozpocznij trening na maszynach',
    optionalCardio: 'Opcjonalne cardio',
    optionalCardioBody: 'Spacer, bieżnia, rower stacjonarny lub orbitrek. Tylko jeśli chcesz.',
    addCardio: 'Dodaj cardio',
    recentActivity: 'Ostatnia aktywność',
    historyLink: 'Historia',
    cardioPending:
      '{count, plural, one {# aktywność czeka na synchronizację} other {# aktywności czeka na synchronizację}}',
    cardioReview:
      '{count, plural, one {# wpis cardio wymaga sprawdzenia} other {# wpisów cardio wymaga sprawdzenia}}',
    reviewCardio: 'Sprawdź cardio',
    cardioSaved: 'Cardio zapisane.',
    noCardioYet: 'Nie zapisano cardio. Dodaj je tylko, jeśli chcesz.',
    cardioReviewLink: 'Sprawdź w Ustawienia → Import',
    gym: 'Siłownia',
    legacySavedToAccount: 'Zapisano na koncie (potwierdzenie legacy po dokładnym ID)',
  },
  cardio: {
    ...en.cardio,
    title: 'Dodaj opcjonalne cardio',
    intro: 'Zapisuj tylko to, co zrobiłeś. Pomiń pomiary, których nie znasz.',
    formIntro: 'Rzeczywisty czas jest wymagany. Dystans i ustawienia maszyny są opcjonalne.',
    close: 'Zamknij',
    walk: 'Spacer',
    treadmill: 'Bieżnia',
    bike: 'Rower stacjonarny',
    elliptical: 'Orbitrek',
    walkHint: 'Spacer na zewnątrz lub w pomieszczeniu',
    treadmillHint: 'Bieżnia w pomieszczeniu',
    bikeHint: 'Rower stacjonarny',
    ellipticalHint: 'Orbitrek',
    changeActivity: 'Zmień aktywność',
    minutes: 'Czas (minuty)',
    minutesPlaceholder: 'Rzeczywiste minuty',
    minutesInvalid:
      'Wpisz rzeczywiste minuty od 0,02 do 1440 z maksymalnie dwoma miejscami po przecinku.',
    minutesRequired: 'Wpisz rzeczywisty czas w minutach.',
    distance: 'Dystans (opcjonalnie)',
    distancePlaceholder: 'Nie zmierzono',
    unit: 'Jednostka',
    mi: 'mi',
    km: 'km',
    distanceInvalid: 'Wpisz zmierzony dystans od 0,001 do 500.',
    date: 'Data',
    dateInvalid: 'Wybierz dzisiaj lub wcześniejszą datę.',
    moreDetails: 'Więcej szczegółów (opcjonalnie)',
    startTime: 'Godzina rozpoczęcia (opcjonalnie)',
    startTimeHint: 'Zostaw puste, jeśli znasz tylko datę. Godzina nie zostanie zgadnięta.',
    startTimeAmbiguous:
      'Ta godzina występuje dwukrotnie w tej dacie. Wybierz inną godzinę lub zostaw puste.',
    startTimeGap: 'Ta godzina nie istnieje w tej dacie. Wybierz inną godzinę lub zostaw puste.',
    startTimeFuture: 'Godzina rozpoczęcia plus czas nie może być w przyszłości.',
    gym: 'Siłownia (opcjonalnie)',
    noGym: 'Brak siłowni',
    gymHint: 'Wybierz siłownię tylko, jeśli tam byłeś. Nigdy nie jest później zgadywana.',
    speed: 'Prędkość',
    incline: 'Nachylenie (%)',
    resistance: 'Poziom oporu',
    notMeasured: 'Nie zmierzono',
    speedInvalid: 'Wpisz prędkość większą od 0 do {max}.',
    inclineInvalid: 'Wpisz nachylenie od -15 do 40 z jednym miejscem po przecinku.',
    resistanceInvalid: 'Wpisz całkowity poziom oporu od 1 do 100.',
    save: 'Zapisz cardio',
    saving: 'Zapisywanie…',
    discard: 'Odrzuć ten wpis',
    saveError: 'Nie udało się zapisać cardio na tym urządzeniu. Spróbuj ponownie.',
    saved: 'Cardio zapisane.',
    distanceConverted:
      'Przeliczono z {from}; fizyczny dystans został zachowany. Edytuj liczbę, aby zapisać nowy pomiar.',
    speedConverted: 'Przeliczono z {from}. Edytuj liczbę, aby zapisać nowy pomiar.',
  },
  sync: {
    ...en.sync,
    kindCardio: 'Cardio',
    reviewStatus: 'Wymaga sprawdzenia',
    resolvedStatus: 'Sprawdzenie zakończone',
    reviewRequired:
      '{count, plural, one {# element wymaga sprawdzenia} other {# elementów wymaga sprawdzenia}}',
    reviewHelp:
      'Ta aktywność może nakładać się na istniejący wpis. Niczego nie scalono. Sprawdź ją, zanim zostanie uznana za potwierdzoną.',
    openReview: 'Otwórz sprawdzenia',
    receiptNotFound:
      'Jeszcze nie zapisano na serwerze. Ponów ten wpis; ID operacji i szczegóły pozostają bez zmian.',
    receiptFailed:
      'Nie udało się sprawdzić statusu zapisu. Nadal oczekuje na tym urządzeniu. Spróbuj ponownie, gdy będziesz online.',
    receiptAccountChanged:
      'Konto się zmieniło. Zaloguj się ponownie przed sprawdzeniem tego wpisu.',
    receiptStaleGeneration:
      'Ten wpis należy do wcześniejszej generacji konta i nie został potwierdzony. Nie będzie ponawiany automatycznie. Pobierz kopię odzyskiwania i sprawdź ją przed dalszym działaniem.',
    receiptConflict:
      'Zapisana kopia o tym ID operacji istnieje z innymi szczegółami, więc nie została potwierdzona. Pobierz kopię odzyskiwania i sprawdź ją zamiast ponawiać.',
    receiptUnverified:
      'Serwer ma zapisaną kopię, ale nie mógł zweryfikować dokładnego zgodnego odcisku kanonicznego. Nie jest liczona jako potwierdzona.',
    receiptUnverifiedUnknown:
      'Nie udało się wyznaczyć dokładnego odcisku kanonicznego, więc wpisu nie można liczyć jako potwierdzonego. Wyeksportuj kopię odzyskiwania przed dalszym działaniem.',
    receiptLegacyConfirmed:
      'Potwierdzono na serwerze przez legacy potwierdzenie po dokładnym ID. Oryginalny wpis v1 nie ma odcisku kanonicznego.',
    staleGenerationHelp:
      'Zapisano przed przywróceniem konta. Pobierz kopię odzyskiwania i sprawdź ją w Synchronizacji i odzyskiwaniu.',
    conflictHelp:
      'To ID operacji zapisano już z innymi szczegółami. Pobierz kopię odzyskiwania i sprawdź ją.',
    technicalDetails: 'Szczegóły techniczne',
  },
  details: {
    ...en.details,
    chooserLabel: 'Wybierz tę dokładną maszynę',
    chooserHint:
      'Wyświetlane są tylko maszyny z tej siłowni dla tego wariantu. Ostatnio używane dokładne maszyny są pierwsze; wybierz fizyczną maszynę, której używasz.',
    choiceSeat: 'Siedzenie {value}',
    choiceNoDetails: 'Brak zapisanych szczegółów',
    choiceCurrent: 'Wybrano',
    useWithoutIdentifying: 'Użyj bez identyfikowania',
    aliasLabel: 'Alias (opcjonalnie)',
    aliasPlaceholder: 'np. Przy oknie (maks. 60 znaków)',
  },
  preferences: {
    ...en.preferences,
    daysHelp:
      'Wybierz dni tygodnia dla zaplanowanych treningów maszynowych na całe ciało. W inne dni nadal możesz rozpocząć trening na maszynach; cardio jest zawsze opcjonalne.',
    walkTitle: 'Opcjonalne ustawienie cardio (dawny cel spacerów)',
    walkEnabled: 'Pokaż osobisty dzienny cel spacerów (opcjonalnie)',
    summaryDaysNone:
      'Brak zaplanowanych dni treningowych; nadal możesz rozpocząć trening na maszynach każdego dnia.',
  },
  session: {
    ...en.session,
    unidentifiedMachine: 'Nie zidentyfikowano maszyny',
    unidentifiedWhy:
      'Obciążenie zaczyna się puste. Wybierz dokładną maszynę albo kontynuuj bez identyfikacji.',
  },

  machineProgress: {
    ...en.machineProgress,
    cardioTitle: 'Opcjonalne cardio',
    cardioIntro:
      'Zapisany czas według aktywności i lokalnej daty. Dystans pokazywany tylko wtedy, gdy został zmierzony; nie zakłada się celów ani sum.',
    cardioEmpty: 'Brak cardio w tym zakresie. Cardio jest opcjonalne.',
    cardioDate: 'Data',
    cardioDurationColumn: 'Czas',
    cardioDistanceColumn: 'Dystans',
    cardioNotMeasured: 'Nie zmierzono',
    cardioGroupSummary: '{count, plural, one {# wpis} other {# wpisów}} · {duration}',
    cardioGroupDistance: 'Zmierzony dystans {distance}',
    cardioGroupNoDistance: 'Brak zmierzonego dystansu',
    cardioConverted: '≈ {value}',
    walkGoalOptIn:
      'Stary cel spacerów jest włączony (opcjonalnie): {goal}. Nie jest używany w sumach postępu.',
  },
};
