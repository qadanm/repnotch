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
    offPlanTitle: 'Kein Maschinentraining geplant',
    offPlanBody:
      'Starte den Ganzkörper-Maschinenkreis, wann du willst. Cardio ist optional und getrennt.',
    weekMachineSummary: '{full} von {target} Trainings',
    weekMachineNoTarget: '{full} Trainings',
    startMachine: 'Maschinentraining starten',
    optionalCardio: 'Optionales Cardio',
    optionalCardioBody: 'Gehen, Laufband, Standfahrrad oder Crosstrainer. Nur wenn du willst.',
    addCardio: 'Cardio hinzufügen',
    recentActivity: 'Letzte Aktivität',
    historyLink: 'Verlauf',
    cardioPending:
      '{count, plural, one {# Aktivität wartet auf Synchronisierung} other {# Aktivitäten warten auf Synchronisierung}}',
    cardioReview:
      '{count, plural, one {# Cardio-Eintrag muss geprüft werden} other {# Cardio-Einträge müssen geprüft werden}}',
    reviewCardio: 'Cardio prüfen',
    cardioSaved: 'Cardio gespeichert.',
    noCardioYet: 'Kein Cardio aufgezeichnet. Füge es nur hinzu, wenn du willst.',
    cardioReviewLink: 'Unter Einstellungen → Importe prüfen',
    gym: 'Studio',
    legacySavedToAccount: 'In deinem Konto gespeichert (Legacy-Bestätigung über exakte ID)',
  },
  cardio: {
    ...en.cardio,
    title: 'Optionales Cardio hinzufügen',
    intro: 'Halte nur fest, was du gemacht hast. Lass Messwerte weg, die du nicht kennst.',
    formIntro:
      'Die tatsächliche Dauer ist erforderlich. Distanz und Geräteeinstellungen sind optional.',
    close: 'Schließen',
    walk: 'Gehen',
    treadmill: 'Laufband',
    bike: 'Standfahrrad',
    elliptical: 'Crosstrainer',
    walkHint: 'Gehen drinnen oder draußen',
    treadmillHint: 'Laufband drinnen',
    bikeHint: 'Standfahrrad',
    ellipticalHint: 'Crosstrainer',
    changeActivity: 'Aktivität ändern',
    minutes: 'Dauer (Minuten)',
    minutesPlaceholder: 'Tatsächliche Minuten',
    minutesInvalid:
      'Gib tatsächliche Minuten von 0,02 bis 1440 mit höchstens zwei Nachkommastellen ein.',
    minutesRequired: 'Gib die tatsächliche Dauer in Minuten ein.',
    distance: 'Distanz (optional)',
    distancePlaceholder: 'Nicht gemessen',
    unit: 'Einheit',
    mi: 'mi',
    km: 'km',
    distanceInvalid: 'Gib eine gemessene Distanz von 0,001 bis 500 ein.',
    date: 'Datum',
    dateInvalid: 'Wähle heute oder ein früheres Datum.',
    moreDetails: 'Weitere Angaben (optional)',
    startTime: 'Startzeit (optional)',
    startTimeHint: 'Leer lassen, wenn du nur das Datum kennst. Es wird keine Uhrzeit geraten.',
    startTimeAmbiguous:
      'Diese Uhrzeit kommt an diesem Datum zweimal vor. Wähle eine andere Zeit oder lass das Feld leer.',
    startTimeGap:
      'Diese Uhrzeit gibt es an diesem Datum nicht. Wähle eine andere Zeit oder lass das Feld leer.',
    startTimeFuture: 'Startzeit plus Dauer darf nicht in der Zukunft liegen.',
    gym: 'Studio (optional)',
    noGym: 'Kein Studio',
    gymHint: 'Wähle ein Studio nur, wenn du dort warst. Es wird später nie abgeleitet.',
    speed: 'Geschwindigkeit',
    incline: 'Steigung (%)',
    resistance: 'Widerstandsstufe',
    notMeasured: 'Nicht gemessen',
    speedInvalid: 'Gib eine Geschwindigkeit über 0 bis {max} ein.',
    inclineInvalid: 'Gib eine Steigung von -15 bis 40 mit einer Nachkommastelle ein.',
    resistanceInvalid: 'Gib eine ganze Widerstandsstufe von 1 bis 100 ein.',
    save: 'Cardio speichern',
    saving: 'Speichert…',
    discard: 'Diesen Eintrag verwerfen',
    saveError:
      'Dieser Cardio-Eintrag konnte auf diesem Gerät nicht gespeichert werden. Versuche es erneut.',
    saved: 'Cardio gespeichert.',
    distanceConverted:
      'Von {from} umgerechnet; die physische Distanz bleibt erhalten. Bearbeite die Zahl, um eine neue Messung zu erfassen.',
    speedConverted: 'Von {from} umgerechnet. Bearbeite die Zahl, um eine neue Messung zu erfassen.',
  },
  sync: {
    ...en.sync,
    kindCardio: 'Cardio',
    reviewStatus: 'Prüfung nötig',
    resolvedStatus: 'Prüfung erledigt',
    reviewRequired:
      '{count, plural, one {# Eintrag muss geprüft werden} other {# Einträge müssen geprüft werden}}',
    reviewHelp:
      'Diese Aktivität könnte einen vorhandenen Eintrag überlappen. Nichts wurde zusammengeführt. Prüfe sie, bevor sie als bestätigt zählt.',
    openReview: 'Prüfungen öffnen',
    receiptNotFound:
      'Noch nicht auf dem Server gespeichert. Wiederhole diesen Eintrag; Vorgangs-ID und Angaben bleiben unverändert.',
    receiptFailed:
      'Speicherstatus konnte nicht geprüft werden. Der Eintrag ist auf diesem Gerät weiter ausstehend. Versuche es online erneut.',
    receiptAccountChanged: 'Konto geändert. Melde dich erneut an, bevor du diesen Eintrag prüfst.',
    receiptStaleGeneration:
      'Dieser Eintrag stammt aus einer früheren Account-Generation und wurde nicht bestätigt. Er wird nicht automatisch wiederholt. Lade eine Wiederherstellungskopie herunter und prüfe ihn, bevor du weitermachst.',
    receiptConflict:
      'Unter dieser Vorgangs-ID existiert bereits ein Eintrag mit anderen Angaben; er wurde nicht bestätigt. Lade eine Wiederherstellungskopie herunter und prüfe ihn, statt es erneut zu versuchen.',
    receiptUnverified:
      'Der Server hat eine Kopie, konnte aber die exakte kanonische Übereinstimmung nicht prüfen. Sie zählt nicht als bestätigt.',
    receiptUnverifiedUnknown:
      'Der exakte kanonische Fingerabdruck konnte nicht abgeleitet werden; der Eintrag zählt nicht als bestätigt. Exportiere vor weiteren Schritten eine Wiederherstellungskopie.',
    receiptLegacyConfirmed:
      'Auf dem Server über die Legacy-Bestätigung per exakter ID bestätigt. Der ursprüngliche v1-Eintrag hat keinen kanonischen Fingerabdruck.',
    staleGenerationHelp:
      'Vor einer Kontowiederherstellung erfasst. Lade eine Wiederherstellungskopie herunter und prüfe sie in Sync und Wiederherstellung.',
    conflictHelp:
      'Diese Vorgangs-ID wurde bereits mit anderen Angaben gespeichert. Lade eine Wiederherstellungskopie herunter und prüfe sie.',
    technicalDetails: 'Technische Details',
  },
  details: {
    ...en.details,
    chooserLabel: 'Diese genaue Maschine wählen',
    chooserHint:
      'Nur Geräte in diesem Studio für diese Variante werden angezeigt. Zuletzt genutzte genaue Maschinen zuerst; wähle das physische Gerät, an dem du bist.',
    choiceSeat: 'Sitz {value}',
    choiceNoDetails: 'Noch keine gespeicherten Angaben',
    choiceCurrent: 'Ausgewählt',
    useWithoutIdentifying: 'Ohne Identifizierung verwenden',
    aliasLabel: 'Alias (optional)',
    aliasPlaceholder: 'z. B. Am Fenster (max. 60 Zeichen)',
  },
  preferences: {
    ...en.preferences,
    daysHelp:
      'Wähle die Wochentage für geplante Ganzkörper-Maschineneinheiten. An anderen Tagen kannst du trotzdem ein Maschinentraining starten; Cardio ist immer optional.',
    walkTitle: 'Optionale Cardio-Einstellung (altes Gehziel)',
    walkEnabled: 'Persönliches tägliches Gehziel anzeigen (optional)',
    summaryDaysNone:
      'Keine geplanten Trainingstage; du kannst an jedem Tag ein Maschinentraining starten.',
  },
  session: {
    ...en.session,
    unidentifiedMachine: 'Keine Maschine identifiziert',
    unidentifiedWhy:
      'Die Last beginnt leer. Wähle die genaue Maschine oder trainiere weiter, ohne sie zu identifizieren.',
  },

  machineProgress: {
    ...en.machineProgress,
    cardioTitle: 'Optionales Cardio',
    cardioIntro:
      'Aufgezeichnete Dauer nach Aktivität und lokalem Datum. Distanz wird nur angezeigt, wenn sie gemessen wurde; keine Ziele oder Summen werden angenommen.',
    cardioEmpty: 'In diesem Zeitraum kein Cardio aufgezeichnet. Cardio ist optional.',
    cardioDate: 'Datum',
    cardioDurationColumn: 'Dauer',
    cardioDistanceColumn: 'Distanz',
    cardioNotMeasured: 'Nicht gemessen',
    cardioGroupSummary: '{count, plural, one {# Eintrag} other {# Einträge}} · {duration}',
    cardioGroupDistance: 'Gemessene Distanz {distance}',
    cardioGroupNoDistance: 'Keine gemessene Distanz',
    cardioConverted: '≈ {value}',
    walkGoalOptIn:
      'Altes Gehziel ist aktiv (optional): {goal}. Es wird nicht für Fortschrittssummen verwendet.',
  },
};
