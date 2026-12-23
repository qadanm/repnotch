// Machine Day copy with localized Today card strings; the remaining
// Machine Day catalog still falls back to English.
import { machines as en } from '../en/machines';

export const machines = {
  ...en,
  today: {
    ...en.today,
    eyebrow: 'Registro de entrenamiento en máquinas',
    headline: 'Tu última serie, justo donde la dejaste.',
    body: 'Recuerda el asiento, la almohadilla y el pasador de cada máquina. Esquiva el equipo ocupado sin perder una serie.',
    start: 'Empezar con máquinas',
    resume: 'Retomar el circuito sin terminar',
    resumeMeta: '{count} de 16 series registradas · guardado en este teléfono',
    skipSetup: 'Omitir configuración',
    otherTraining: 'Otro entrenamiento',
    walkingDay: 'Día de caminata',
    openWalk: 'Abrir la caminata de hoy',
    walkToday: '{miles} / 1 milla hoy',
    pendingSync:
      '{count, plural, one {# elemento esperando sincronización} other {# elementos esperando sincronización}}',
    noRequirements: 'No necesitas medidas corporales, fotos ni membresía de gimnasio.',
    illustrationNote: 'Ilustración editorial para Repnotch.',
    offPlanTitle: 'No hay entrenamiento de máquinas planificado',
    offPlanBody:
      'Empieza el circuito de máquinas de cuerpo completo cuando quieras. El cardio es opcional y aparte.',
    weekMachineSummary: '{full} de {target} entrenamientos',
    weekMachineNoTarget: '{full} entrenamientos',
    startMachine: 'Empezar entrenamiento de máquinas',
    optionalCardio: 'Cardio opcional',
    optionalCardioBody: 'Caminar, cinta, bicicleta estática o elíptica. Solo si tú quieres.',
    addCardio: 'Añadir cardio',
    recentActivity: 'Actividad reciente',
    historyLink: 'Historial',
    cardioPending:
      '{count, plural, one {# actividad esperando sincronización} other {# actividades esperando sincronización}}',
    cardioReview:
      '{count, plural, one {# registro de cardio necesita revisión} other {# registros de cardio necesitan revisión}}',
    reviewCardio: 'Revisar cardio',
    cardioSaved: 'Cardio guardado.',
    noCardioYet: 'No hay cardio registrado. Añádelo solo si quieres.',
    cardioReviewLink: 'Revisar en Ajustes → Importaciones',
    gym: 'Gimnasio',
    legacySavedToAccount: 'Guardado en tu cuenta (confirmación heredada por ID exacto)',
  },
  cardio: {
    ...en.cardio,
    title: 'Añadir cardio opcional',
    intro: 'Registra solo lo que hiciste. Omite cualquier medición que no conozcas.',
    formIntro:
      'La duración real es obligatoria. La distancia y los ajustes de la máquina son opcionales.',
    close: 'Cerrar',
    walk: 'Caminar',
    treadmill: 'Cinta de correr',
    bike: 'Bicicleta estática',
    elliptical: 'Elíptica',
    walkHint: 'Caminata al aire libre o interior',
    treadmillHint: 'Cinta de correr interior',
    bikeHint: 'Bicicleta estática',
    ellipticalHint: 'Máquina elíptica',
    changeActivity: 'Cambiar actividad',
    minutes: 'Duración (minutos)',
    minutesPlaceholder: 'Minutos reales',
    minutesInvalid: 'Introduce minutos reales de 0,02 a 1440 con como máximo dos decimales.',
    minutesRequired: 'Introduce la duración real en minutos.',
    distance: 'Distancia (opcional)',
    distancePlaceholder: 'No medida',
    unit: 'Unidad',
    mi: 'mi',
    km: 'km',
    distanceInvalid: 'Introduce una distancia medida de 0,001 a 500.',
    date: 'Fecha',
    dateInvalid: 'Elige hoy o una fecha anterior.',
    moreDetails: 'Más detalles (opcional)',
    startTime: 'Hora de inicio (opcional)',
    startTimeHint: 'Déjalo en blanco si solo sabes la fecha. No se adivinará ninguna hora.',
    startTimeAmbiguous:
      'Esa hora ocurre dos veces en esta fecha. Elige otra hora o déjalo en blanco.',
    startTimeGap: 'Esa hora no existe en esta fecha. Elige otra hora o déjalo en blanco.',
    startTimeFuture: 'La hora de inicio más la duración no puede estar en el futuro.',
    gym: 'Gimnasio (opcional)',
    noGym: 'Sin gimnasio',
    gymHint: 'Elige un gimnasio solo si estuviste allí. Nunca se deduce después.',
    speed: 'Velocidad',
    incline: 'Inclinación (%)',
    resistance: 'Nivel de resistencia',
    notMeasured: 'No medida',
    speedInvalid: 'Introduce una velocidad mayor que 0 hasta {max}.',
    inclineInvalid: 'Introduce una inclinación de -15 a 40 con un decimal.',
    resistanceInvalid: 'Introduce un nivel de resistencia entero de 1 a 100.',
    save: 'Guardar cardio',
    saving: 'Guardando…',
    discard: 'Descartar esta entrada',
    saveError: 'No se pudo guardar esta entrada de cardio en este dispositivo. Inténtalo de nuevo.',
    saved: 'Cardio guardado.',
    distanceConverted:
      'Convertido desde {from}; se conserva la distancia física. Edita el número para registrar una nueva medición.',
    speedConverted: 'Convertido desde {from}. Edita el número para registrar una nueva medición.',
  },
  sync: {
    ...en.sync,
    kindCardio: 'Cardio',
    reviewStatus: 'Necesita revisión',
    resolvedStatus: 'Revisión resuelta',
    reviewRequired:
      '{count, plural, one {# elemento necesita revisión} other {# elementos necesitan revisión}}',
    reviewHelp:
      'Esta actividad puede solaparse con un registro existente. No se combinó nada. Revísala antes de que cuente como confirmada.',
    openReview: 'Abrir revisiones',
    receiptNotFound:
      'Aún no guardado en el servidor. Reintenta este registro; el ID de operación y los detalles no cambian.',
    receiptFailed:
      'No se pudo comprobar el estado de guardado. Sigue pendiente en este dispositivo. Inténtalo cuando estés en línea.',
    receiptAccountChanged:
      'La cuenta cambió. Vuelve a iniciar sesión antes de comprobar este registro.',
    receiptStaleGeneration:
      'Este registro pertenece a una generación de cuenta anterior y no se confirmó. No se reintentará automáticamente. Descarga una copia de recuperación y revísala antes de continuar.',
    receiptConflict:
      'Ya existe un registro guardado con este ID de operación y otros detalles, así que no se confirmó. Descarga una copia de recuperación y revísala en lugar de reintentar.',
    receiptUnverified:
      'El servidor tiene una copia guardada pero no pudo verificar su coincidencia canónica exacta. No se cuenta como confirmada.',
    receiptUnverifiedUnknown:
      'No se pudo derivar la huella canónica exacta, así que no puede contarse como confirmada. Exporta una copia de recuperación antes de continuar.',
    receiptLegacyConfirmed:
      'Confirmado en el servidor mediante el recibo heredado de ID exacto. El registro v1 original no tiene huella canónica.',
    staleGenerationHelp:
      'Capturado antes de una restauración de cuenta. Descarga una copia de recuperación y revísala en Sincronización y recuperación.',
    conflictHelp:
      'Este ID de operación ya se guardó con otros detalles. Descarga una copia de recuperación y revísala.',
    technicalDetails: 'Detalles técnicos',
  },
  details: {
    ...en.details,
    chooserLabel: 'Elige esta máquina exacta',
    chooserHint:
      'Solo se muestran equipos de este gimnasio para esta variante. Primero las máquinas exactas usadas recientemente; elige la unidad física que estás usando.',
    choiceSeat: 'Asiento {value}',
    choiceNoDetails: 'Aún no hay detalles guardados',
    choiceCurrent: 'Seleccionada',
    useWithoutIdentifying: 'Usar sin identificar',
    aliasLabel: 'Alias (opcional)',
    aliasPlaceholder: 'p. ej. Junto a la ventana (máx. 60 caracteres)',
  },
  preferences: {
    ...en.preferences,
    daysHelp:
      'Elige los días de la semana para planificar sesiones de máquinas de cuerpo completo. Otros días aún permiten empezar un entrenamiento de máquinas; el cardio siempre es opcional.',
    walkTitle: 'Preferencia de cardio opcional (meta de caminata antigua)',
    walkEnabled: 'Mostrar una meta diaria personal de caminata (opcional)',
    summaryDaysNone:
      'Sin días de entrenamiento planificados; igualmente puedes empezar un entrenamiento de máquinas cualquier día.',
  },
  session: {
    ...en.session,
    unidentifiedMachine: 'Ninguna máquina identificada',
    unidentifiedWhy:
      'La carga empieza en blanco. Elige la máquina exacta o sigue sin identificarla.',
  },

  machineProgress: {
    ...en.machineProgress,
    cardioTitle: 'Cardio opcional',
    cardioIntro:
      'Duración registrada por actividad y fecha local. La distancia se muestra solo cuando se midió; no se asumen metas ni totales.',
    cardioEmpty: 'No hay cardio registrado en este rango. El cardio es opcional.',
    cardioDate: 'Fecha',
    cardioDurationColumn: 'Duración',
    cardioDistanceColumn: 'Distancia',
    cardioNotMeasured: 'No medida',
    cardioGroupSummary: '{count, plural, one {# registro} other {# registros}} · {duration}',
    cardioGroupDistance: 'Distancia medida {distance}',
    cardioGroupNoDistance: 'Sin distancia medida',
    cardioConverted: '≈ {value}',
    walkGoalOptIn:
      'La meta antigua de caminata está activada (opcional): {goal}. No se usa para los totales de progreso.',
  },
};
