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
    offPlanTitle: 'Nessun allenamento macchine pianificato',
    offPlanBody:
      'Inizia il circuito macchine per tutto il corpo quando vuoi. Il cardio è facoltativo e separato.',
    weekMachineSummary: '{full} di {target} allenamenti',
    weekMachineNoTarget: '{full} allenamenti',
    startMachine: 'Inizia allenamento macchine',
    optionalCardio: 'Cardio facoltativo',
    optionalCardioBody: 'Camminata, tapis, cyclette o ellittica. Solo se vuoi.',
    addCardio: 'Aggiungi cardio',
    recentActivity: 'Attività recente',
    historyLink: 'Cronologia',
    cardioPending:
      '{count, plural, one {# attività in attesa di sincronizzazione} other {# attività in attesa di sincronizzazione}}',
    cardioReview:
      '{count, plural, one {# voce cardio da verificare} other {# voci cardio da verificare}}',
    reviewCardio: 'Verifica cardio',
    cardioSaved: 'Cardio salvato.',
    noCardioYet: 'Nessun cardio registrato. Aggiungilo solo se vuoi.',
    cardioReviewLink: 'Verifica in Impostazioni → Importazioni',
    gym: 'Palestra',
    legacySavedToAccount: 'Salvato nel tuo account (conferma legacy tramite ID esatto)',
  },
  cardio: {
    ...en.cardio,
    title: 'Aggiungi cardio facoltativo',
    intro: 'Registra solo ciò che hai fatto. Salta qualsiasi misurazione non conosci.',
    formIntro:
      'La durata effettiva è obbligatoria. Distanza e impostazioni della macchina sono facoltative.',
    close: 'Chiudi',
    walk: 'Camminata',
    treadmill: 'Tapis roulant',
    bike: 'Cyclette',
    elliptical: 'Ellittica',
    walkHint: 'Camminata all’aperto o al chiuso',
    treadmillHint: 'Tapis roulant in palestra',
    bikeHint: 'Cyclette',
    ellipticalHint: 'Ellittica',
    changeActivity: 'Cambia attività',
    minutes: 'Durata (minuti)',
    minutesPlaceholder: 'Minuti effettivi',
    minutesInvalid: 'Inserisci minuti effettivi da 0,02 a 1440 con al massimo due decimali.',
    minutesRequired: 'Inserisci la durata effettiva in minuti.',
    distance: 'Distanza (facoltativa)',
    distancePlaceholder: 'Non misurata',
    unit: 'Unità',
    mi: 'mi',
    km: 'km',
    distanceInvalid: 'Inserisci una distanza misurata da 0,001 a 500.',
    date: 'Data',
    dateInvalid: 'Scegli oggi o una data precedente.',
    moreDetails: 'Altri dettagli (facoltativi)',
    startTime: 'Ora di inizio (facoltativa)',
    startTimeHint: 'Lascia vuoto se conosci solo la data. Nessun orario verrà indovinato.',
    startTimeAmbiguous:
      'Questo orario compare due volte in questa data. Scegli un altro orario o lascia vuoto.',
    startTimeGap: 'Questo orario non esiste in questa data. Scegli un altro orario o lascia vuoto.',
    startTimeFuture: 'L’ora di inizio più la durata non può essere nel futuro.',
    gym: 'Palestra (facoltativa)',
    noGym: 'Nessuna palestra',
    gymHint: 'Scegli una palestra solo se eri lì. Non viene mai dedotta dopo.',
    speed: 'Velocità',
    incline: 'Inclinazione (%)',
    resistance: 'Livello di resistenza',
    notMeasured: 'Non misurato',
    speedInvalid: 'Inserisci una velocità maggiore di 0 fino a {max}.',
    inclineInvalid: 'Inserisci un’inclinazione da -15 a 40 con un decimale.',
    resistanceInvalid: 'Inserisci un livello di resistenza intero da 1 a 100.',
    save: 'Salva cardio',
    saving: 'Salvataggio…',
    discard: 'Elimina questa voce',
    saveError: 'Impossibile salvare questo cardio su questo dispositivo. Riprova.',
    saved: 'Cardio salvato.',
    distanceConverted:
      'Convertito da {from}; la distanza fisica è mantenuta. Modifica il numero per registrare una nuova misurazione.',
    speedConverted:
      'Convertito da {from}. Modifica il numero per registrare una nuova misurazione.',
  },
  sync: {
    ...en.sync,
    kindCardio: 'Cardio',
    reviewStatus: 'Da verificare',
    resolvedStatus: 'Verifica risolta',
    reviewRequired:
      '{count, plural, one {# elemento da verificare} other {# elementi da verificare}}',
    reviewHelp:
      'Questa attività potrebbe sovrapporsi a una voce esistente. Nulla è stato unito. Verificala prima che valga come confermata.',
    openReview: 'Apri verifiche',
    receiptNotFound:
      'Non ancora salvato sul server. Riprova questo elemento; l’ID operazione e i dettagli restano invariati.',
    receiptFailed:
      'Impossibile controllare lo stato di salvataggio. È ancora in attesa su questo dispositivo. Riprova quando sei online.',
    receiptAccountChanged:
      'Account cambiato. Accedi di nuovo prima di controllare questo elemento.',
    receiptStaleGeneration:
      'Questo elemento appartiene a una generazione dell’account precedente e non è stato confermato. Non verrà ritentato automaticamente. Scarica una copia di recupero e controllala prima di procedere.',
    receiptConflict:
      'Esiste già una copia salvata con questo ID operazione ma dettagli diversi, quindi non è stata confermata. Scarica una copia di recupero e controllala invece di riprovare.',
    receiptUnverified:
      'Il server ha una copia ma non ha potuto verificare la corrispondenza canonica esatta. Non viene contata come confermata.',
    receiptUnverifiedUnknown:
      'Non è stato possibile derivare l’impronta canonica esatta, quindi non può essere contata come confermata. Esporta una copia di recupero prima di procedere.',
    receiptLegacyConfirmed:
      'Confermato sul server tramite ricevuta legacy a ID esatto. L’elemento v1 originale non ha un’impronta canonica.',
    staleGenerationHelp:
      'Catturato prima di un ripristino dell’account. Scarica una copia di recupero e controllala in Sincronizzazione e recupero.',
    conflictHelp:
      'Questo ID operazione è già stato salvato con dettagli diversi. Scarica una copia di recupero e controllala.',
    technicalDetails: 'Dettagli tecnici',
  },
  details: {
    ...en.details,
    chooserLabel: 'Scegli questa macchina esatta',
    chooserHint:
      'Sono elencate solo le attrezzature di questa palestra per questa variante. Prima le macchine esatte usate di recente; scegli l’unità fisica che stai usando.',
    choiceSeat: 'Sedile {value}',
    choiceNoDetails: 'Nessun dettaglio salvato',
    choiceCurrent: 'Selezionata',
    useWithoutIdentifying: 'Usa senza identificare',
    aliasLabel: 'Alias (facoltativo)',
    aliasPlaceholder: 'es. Vicino alla finestra (max 60 caratteri)',
  },
  preferences: {
    ...en.preferences,
    daysHelp:
      'Scegli i giorni per pianificare sessioni macchine per tutto il corpo. Gli altri giorni permettono comunque di iniziare un allenamento macchine; il cardio è sempre facoltativo.',
    walkTitle: 'Preferenza cardio facoltativa (vecchio obiettivo di camminata)',
    walkEnabled: 'Mostra un obiettivo giornaliero personale di camminata (facoltativo)',
    summaryDaysNone:
      'Nessun giorno di allenamento pianificato; puoi comunque iniziare un allenamento macchine ogni giorno.',
  },
  session: {
    ...en.session,
    unidentifiedMachine: 'Nessuna macchina identificata',
    unidentifiedWhy:
      'Il carico parte vuoto. Scegli la macchina esatta oppure continua senza identificarla.',
  },

  machineProgress: {
    ...en.machineProgress,
    cardioTitle: 'Cardio facoltativo',
    cardioIntro:
      'Durata registrata per attività e data locale. La distanza appare solo se misurata; non si presuppongono obiettivi o totali.',
    cardioEmpty: 'Nessun cardio registrato in questo intervallo. Il cardio è facoltativo.',
    cardioDate: 'Data',
    cardioDurationColumn: 'Durata',
    cardioDistanceColumn: 'Distanza',
    cardioNotMeasured: 'Non misurata',
    cardioGroupSummary: '{count, plural, one {# voce} other {# voci}} · {duration}',
    cardioGroupDistance: 'Distanza misurata {distance}',
    cardioGroupNoDistance: 'Nessuna distanza misurata',
    cardioConverted: '≈ {value}',
    walkGoalOptIn:
      'Il vecchio obiettivo di camminata è attivo (facoltativo): {goal}. Non viene usato per i totali dei progressi.',
  },
};
