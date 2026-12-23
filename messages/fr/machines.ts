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
    offPlanTitle: 'Aucune séance sur machines prévue',
    offPlanBody:
      'Commence le circuit machines du corps entier quand tu veux. Le cardio est facultatif et séparé.',
    weekMachineSummary: '{full} séances sur {target}',
    weekMachineNoTarget: '{full} séances',
    startMachine: 'Commencer une séance sur machines',
    optionalCardio: 'Cardio facultatif',
    optionalCardioBody: 'Marche, tapis, vélo stationnaire ou elliptique. Seulement si tu choisis.',
    addCardio: 'Ajouter du cardio',
    recentActivity: 'Activité récente',
    historyLink: 'Historique',
    cardioPending:
      '{count, plural, one {# activité en attente de synchronisation} other {# activités en attente de synchronisation}}',
    cardioReview: '{count, plural, one {# cardio à vérifier} other {# cardios à vérifier}}',
    reviewCardio: 'Vérifier le cardio',
    cardioSaved: 'Cardio enregistré.',
    noCardioYet: 'Aucun cardio enregistré. Ajoute-le seulement si tu le souhaites.',
    cardioReviewLink: 'Vérifier dans Réglages → Importations',
    gym: 'Salle',
    legacySavedToAccount: 'Enregistré sur votre compte (confirmation héritée par ID exact)',
  },
  cardio: {
    ...en.cardio,
    title: 'Ajouter du cardio (facultatif)',
    intro: 'Enregistre uniquement ce que tu as fait. Ignore toute mesure que tu ne connais pas.',
    formIntro:
      'La durée réelle est requise. La distance et les réglages de la machine sont facultatifs.',
    close: 'Fermer',
    walk: 'Marche',
    treadmill: 'Tapis de course',
    bike: 'Vélo stationnaire',
    elliptical: 'Vélo elliptique',
    walkHint: 'Marche en extérieur ou en intérieur',
    treadmillHint: 'Tapis de course en salle',
    bikeHint: 'Vélo stationnaire',
    ellipticalHint: 'Vélo elliptique',
    changeActivity: 'Changer d’activité',
    minutes: 'Durée (minutes)',
    minutesPlaceholder: 'Minutes réelles',
    minutesInvalid: 'Saisis des minutes réelles de 0,02 à 1440 avec au plus deux décimales.',
    minutesRequired: 'Saisis la durée réelle en minutes.',
    distance: 'Distance (facultatif)',
    distancePlaceholder: 'Non mesurée',
    unit: 'Unité',
    mi: 'mi',
    km: 'km',
    distanceInvalid: 'Saisis une distance mesurée de 0,001 à 500.',
    date: 'Date',
    dateInvalid: 'Choisis aujourd’hui ou une date antérieure.',
    moreDetails: 'Plus de détails (facultatif)',
    startTime: 'Heure de début (facultatif)',
    startTimeHint: 'Laisse vide si tu ne connais que la date. Aucune heure ne sera devinée.',
    startTimeAmbiguous:
      'Cette heure se produit deux fois à cette date. Choisis une autre heure ou laisse vide.',
    startTimeGap: 'Cette heure n’existe pas à cette date. Choisis une autre heure ou laisse vide.',
    startTimeFuture: 'L’heure de début plus la durée ne peut pas être dans le futur.',
    gym: 'Salle (facultatif)',
    noGym: 'Aucune salle',
    gymHint: 'Choisis une salle uniquement si tu y étais. Elle n’est jamais déduite plus tard.',
    speed: 'Vitesse',
    incline: 'Inclinaison (%)',
    resistance: 'Niveau de résistance',
    notMeasured: 'Non mesuré',
    speedInvalid: 'Saisis une vitesse supérieure à 0 jusqu’à {max}.',
    inclineInvalid: 'Saisis une inclinaison de -15 à 40 avec une décimale.',
    resistanceInvalid: 'Saisis un niveau de résistance entier de 1 à 100.',
    save: 'Enregistrer le cardio',
    saving: 'Enregistrement…',
    discard: 'Supprimer cette saisie',
    saveError: 'Impossible d’enregistrer ce cardio sur cet appareil. Réessaie.',
    saved: 'Cardio enregistré.',
    distanceConverted:
      'Converti depuis {from} ; la distance physique est conservée. Modifie le nombre pour enregistrer une nouvelle mesure.',
    speedConverted:
      'Converti depuis {from}. Modifie le nombre pour enregistrer une nouvelle mesure.',
  },
  sync: {
    ...en.sync,
    kindCardio: 'Cardio',
    reviewStatus: 'À vérifier',
    resolvedStatus: 'Vérification réglée',
    reviewRequired: '{count, plural, one {# élément à vérifier} other {# éléments à vérifier}}',
    reviewHelp:
      'Cette activité peut chevaucher un enregistrement existant. Rien n’a été fusionné. Vérifie-la avant qu’elle soit confirmée.',
    openReview: 'Ouvrir les vérifications',
    receiptNotFound:
      'Pas encore enregistré sur le serveur. Réessaie cet élément ; l’ID d’opération et les détails restent inchangés.',
    receiptFailed:
      'Impossible de vérifier l’état d’enregistrement. Il reste en attente sur cet appareil. Réessaie une fois en ligne.',
    receiptAccountChanged: 'Compte modifié. Reconnecte-toi avant de vérifier cet élément.',
    receiptStaleGeneration:
      'Cet élément appartient à une génération de compte antérieure et n’a pas été confirmé. Il ne sera pas relancé automatiquement. Télécharge une copie de récupération et vérifie-la avant d’agir.',
    receiptConflict:
      'Une copie enregistrée avec cet ID d’opération existe déjà avec d’autres détails ; elle n’a donc pas été confirmée. Télécharge une copie de récupération et vérifie-la plutôt que de réessayer.',
    receiptUnverified:
      'Le serveur a une copie enregistrée mais n’a pas pu vérifier sa correspondance canonique exacte. Elle n’est pas comptée comme confirmée.',
    receiptUnverifiedUnknown:
      'L’empreinte canonique exacte n’a pas pu être dérivée ; l’élément ne peut pas être compté comme confirmé. Exporte une copie de récupération avant d’agir.',
    receiptLegacyConfirmed:
      'Confirmé sur le serveur via le reçu hérité par ID exact. L’élément v1 d’origine n’a pas d’empreinte canonique.',
    staleGenerationHelp:
      'Capturé avant une restauration de compte. Télécharge une copie de récupération et vérifie-la dans Synchronisation et récupération.',
    conflictHelp:
      'Cet ID d’opération a déjà été enregistré avec d’autres détails. Télécharge une copie de récupération et vérifie-la.',
    technicalDetails: 'Détails techniques',
  },
  details: {
    ...en.details,
    chooserLabel: 'Choisir cette machine exacte',
    chooserHint:
      'Seul le matériel de cette salle pour cette variante est listé. Les machines exactes récentes viennent d’abord ; choisis l’unité physique que tu utilises.',
    choiceSeat: 'Assise {value}',
    choiceNoDetails: 'Aucun détail enregistré',
    choiceCurrent: 'Sélectionnée',
    useWithoutIdentifying: 'Utiliser sans identifier',
    aliasLabel: 'Alias (facultatif)',
    aliasPlaceholder: 'ex. Près de la fenêtre (60 caractères max)',
  },
  preferences: {
    ...en.preferences,
    daysHelp:
      'Choisis les jours pour planifier des séances machines du corps entier. Les autres jours permettent quand même de commencer une séance machines ; le cardio reste toujours facultatif.',
    walkTitle: 'Préférence cardio facultative (ancien objectif de marche)',
    walkEnabled: 'Afficher un objectif quotidien personnel de marche (facultatif)',
    summaryDaysNone:
      'Aucun jour d’entraînement prévu ; tu peux quand même commencer une séance machines n’importe quel jour.',
  },
  session: {
    ...en.session,
    unidentifiedMachine: 'Aucune machine identifiée',
    unidentifiedWhy:
      'La charge démarre vide. Choisis la machine exacte ou continue sans l’identifier.',
  },

  machineProgress: {
    ...en.machineProgress,
    cardioTitle: 'Cardio facultatif',
    cardioIntro:
      'Durée enregistrée par activité et date locale. La distance n’est affichée que si elle a été mesurée ; aucun objectif ni total n’est supposé.',
    cardioEmpty: 'Aucun cardio enregistré sur cette période. Le cardio est facultatif.',
    cardioDate: 'Date',
    cardioDurationColumn: 'Durée',
    cardioDistanceColumn: 'Distance',
    cardioNotMeasured: 'Non mesurée',
    cardioGroupSummary: '{count, plural, one {# entrée} other {# entrées}} · {duration}',
    cardioGroupDistance: 'Distance mesurée {distance}',
    cardioGroupNoDistance: 'Aucune distance mesurée',
    cardioConverted: '≈ {value}',
    walkGoalOptIn:
      'L’ancien objectif de marche est activé (facultatif) : {goal}. Il n’est pas utilisé pour les totaux de progression.',
  },
};
