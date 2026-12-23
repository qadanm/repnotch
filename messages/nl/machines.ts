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
    offPlanTitle: 'Geen machinetraining gepland',
    offPlanBody:
      'Start het full-body machinecircuit wanneer je wilt. Cardio is optioneel en apart.',
    weekMachineSummary: '{full} van {target} trainingen',
    weekMachineNoTarget: '{full} trainingen',
    startMachine: 'Machinetraining starten',
    optionalCardio: 'Optionele cardio',
    optionalCardioBody: 'Wandelen, loopband, hometrainer of crosstrainer. Alleen als je kiest.',
    addCardio: 'Cardio toevoegen',
    recentActivity: 'Recente activiteit',
    historyLink: 'Geschiedenis',
    cardioPending:
      '{count, plural, one {# activiteit wacht op synchronisatie} other {# activiteiten wachten op synchronisatie}}',
    cardioReview:
      '{count, plural, one {# cardio-item moet worden gecontroleerd} other {# cardio-items moeten worden gecontroleerd}}',
    reviewCardio: 'Cardio controleren',
    cardioSaved: 'Cardio opgeslagen.',
    noCardioYet: 'Geen cardio vastgelegd. Voeg het alleen toe als je wilt.',
    cardioReviewLink: 'Controleer in Instellingen → Import',
    gym: 'Sportschool',
    legacySavedToAccount: 'Opgeslagen in je account (legacy bevestiging via exacte ID)',
  },
  cardio: {
    ...en.cardio,
    title: 'Optionele cardio toevoegen',
    intro: 'Leg alleen vast wat je hebt gedaan. Sla metingen over die je niet weet.',
    formIntro: 'Werkelijke duur is verplicht. Afstand en machine-instellingen zijn optioneel.',
    close: 'Sluiten',
    walk: 'Wandelen',
    treadmill: 'Loopband',
    bike: 'Hometrainer',
    elliptical: 'Crosstrainer',
    walkHint: 'Buiten of binnen wandelen',
    treadmillHint: 'Loopband binnen',
    bikeHint: 'Hometrainer',
    ellipticalHint: 'Crosstrainer',
    changeActivity: 'Activiteit wijzigen',
    minutes: 'Duur (minuten)',
    minutesPlaceholder: 'Werkelijke minuten',
    minutesInvalid: 'Voer werkelijke minuten in van 0,02 tot 1440 met maximaal twee decimalen.',
    minutesRequired: 'Voer de werkelijke duur in minuten in.',
    distance: 'Afstand (optioneel)',
    distancePlaceholder: 'Niet gemeten',
    unit: 'Eenheid',
    mi: 'mi',
    km: 'km',
    distanceInvalid: 'Voer een gemeten afstand in van 0,001 tot 500.',
    date: 'Datum',
    dateInvalid: 'Kies vandaag of een eerdere datum.',
    moreDetails: 'Meer details (optioneel)',
    startTime: 'Starttijd (optioneel)',
    startTimeHint: 'Laat leeg als je alleen de datum weet. Er wordt geen tijd geraden.',
    startTimeAmbiguous:
      'Die tijd komt twee keer voor op deze datum. Kies een andere tijd of laat leeg.',
    startTimeGap: 'Die tijd bestaat niet op deze datum. Kies een andere tijd of laat leeg.',
    startTimeFuture: 'Starttijd plus duur mag niet in de toekomst liggen.',
    gym: 'Sportschool (optioneel)',
    noGym: 'Geen sportschool',
    gymHint: 'Kies een sportschool alleen als je er was. Die wordt later nooit afgeleid.',
    speed: 'Snelheid',
    incline: 'Helling (%)',
    resistance: 'Weerstandsniveau',
    notMeasured: 'Niet gemeten',
    speedInvalid: 'Voer een snelheid boven 0 tot {max} in.',
    inclineInvalid: 'Voer een helling in van -15 tot 40 met één decimaal.',
    resistanceInvalid: 'Voer een heel weerstandsniveau in van 1 tot 100.',
    save: 'Cardio opslaan',
    saving: 'Opslaan…',
    discard: 'Deze invoer wissen',
    saveError: 'Kon deze cardio-invoer niet op dit apparaat opslaan. Probeer het opnieuw.',
    saved: 'Cardio opgeslagen.',
    distanceConverted:
      'Omgezet van {from}; de fysieke afstand blijft behouden. Bewerk het getal om een nieuwe meting vast te leggen.',
    speedConverted: 'Omgezet van {from}. Bewerk het getal om een nieuwe meting vast te leggen.',
  },
  sync: {
    ...en.sync,
    kindCardio: 'Cardio',
    reviewStatus: 'Controle nodig',
    resolvedStatus: 'Controle afgehandeld',
    reviewRequired:
      '{count, plural, one {# item heeft controle nodig} other {# items hebben controle nodig}}',
    reviewHelp:
      'Deze activiteit kan overlappen met een bestaande invoer. Er is niets samengevoegd. Controleer het voordat het als bevestigd telt.',
    openReview: 'Controles openen',
    receiptNotFound:
      'Nog niet op de server opgeslagen. Probeer dit item opnieuw; de bewerkings-ID en gegevens blijven ongewijzigd.',
    receiptFailed:
      'Kon de opslagstatus niet controleren. Het staat nog open op dit apparaat. Probeer opnieuw wanneer je online bent.',
    receiptAccountChanged:
      'Account gewijzigd. Meld je opnieuw aan voordat je dit item controleert.',
    receiptStaleGeneration:
      'Dit item hoort bij een eerdere accountgeneratie en is niet bevestigd. Het wordt niet automatisch opnieuw geprobeerd. Download een herstelkopie en controleer die voordat je verdergaat.',
    receiptConflict:
      'Er bestaat al een opgeslagen kopie met deze bewerkings-ID maar andere gegevens, dus het is niet bevestigd. Download een herstelkopie en controleer die in plaats van opnieuw te proberen.',
    receiptUnverified:
      'De server heeft een opgeslagen kopie maar kon de exacte canonieke overeenkomst niet verifiëren. Het telt niet als bevestigd.',
    receiptUnverifiedUnknown:
      'De exacte canonieke vingerafdruk kon niet worden afgeleid, dus het kan niet als bevestigd tellen. Exporteer een herstelkopie voordat je verdergaat.',
    receiptLegacyConfirmed:
      'Bevestigd op de server via de legacy exacte-ID ontvangstbevestiging. Het oorspronkelijke v1-item heeft geen canonieke vingerafdruk.',
    staleGenerationHelp:
      'Vastgelegd vóór een accountherstel. Download een herstelkopie en controleer die in Synchronisatie en herstel.',
    conflictHelp:
      'Deze bewerkings-ID is al opgeslagen met andere gegevens. Download een herstelkopie en controleer die.',
    technicalDetails: 'Technische details',
  },
  details: {
    ...en.details,
    chooserLabel: 'Kies deze exacte machine',
    chooserHint:
      'Alleen apparatuur in deze sportschool voor deze variant wordt getoond. Recent gebruikte exacte machines eerst; kies het fysieke apparaat dat je gebruikt.',
    choiceSeat: 'Zitje {value}',
    choiceNoDetails: 'Nog geen details opgeslagen',
    choiceCurrent: 'Gekozen',
    useWithoutIdentifying: 'Gebruiken zonder te identificeren',
    aliasLabel: 'Alias (optioneel)',
    aliasPlaceholder: 'bijv. Bij het raam (max. 60 tekens)',
  },
  preferences: {
    ...en.preferences,
    daysHelp:
      'Kies de weekdagen voor geplande full-body machinetrainingen. Op andere dagen kun je nog steeds een machinetraining starten; cardio is altijd optioneel.',
    walkTitle: 'Optionele cardiopreferentie (oud wandeldoel)',
    walkEnabled: 'Persoonlijk dagelijks wandeldoel tonen (optioneel)',
    summaryDaysNone:
      'Geen geplande trainingdagen; je kunt elke dag nog steeds een machinetraining starten.',
  },
  session: {
    ...en.session,
    unidentifiedMachine: 'Geen machine geïdentificeerd',
    unidentifiedWhy:
      'De belasting begint leeg. Kies de exacte machine of ga verder zonder te identificeren.',
  },

  machineProgress: {
    ...en.machineProgress,
    cardioTitle: 'Optionele cardio',
    cardioIntro:
      'Vastgelegde duur per activiteit en lokale datum. Afstand wordt alleen getoond als die is gemeten; er worden geen doelen of totalen aangenomen.',
    cardioEmpty: 'Geen cardio vastgelegd in dit bereik. Cardio is optioneel.',
    cardioDate: 'Datum',
    cardioDurationColumn: 'Duur',
    cardioDistanceColumn: 'Afstand',
    cardioNotMeasured: 'Niet gemeten',
    cardioGroupSummary: '{count, plural, one {# item} other {# items}} · {duration}',
    cardioGroupDistance: 'Gemeten afstand {distance}',
    cardioGroupNoDistance: 'Geen gemeten afstand',
    cardioConverted: '≈ {value}',
    walkGoalOptIn:
      'Het oude wandeldoel staat aan (optioneel): {goal}. Het wordt niet gebruikt voor progressietotalen.',
  },
};
