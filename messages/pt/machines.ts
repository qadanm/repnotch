// Machine Day copy with localized Today card strings; the remaining
// Machine Day catalog still falls back to English.
import { machines as en } from '../en/machines';

export const machines = {
  ...en,
  today: {
    ...en.today,
    eyebrow: 'Registro de treino em máquinas',
    headline: 'Sua última série, exatamente onde você parou.',
    body: 'Lembre o assento, a almofada e o pino de cada máquina. Contorne o equipamento ocupado sem perder uma série.',
    start: 'Começar com máquinas',
    resume: 'Retomar o circuito inacabado',
    resumeMeta: '{count} de 16 séries registradas · neste telefone',
    skipSetup: 'Pular configuração',
    otherTraining: 'Outro treino',
    walkingDay: 'Dia de caminhada',
    openWalk: 'Abrir a caminhada de hoje',
    walkToday: '{miles} / 1 milha hoje',
    pendingSync:
      '{count, plural, one {# item aguardando sincronização} other {# itens aguardando sincronização}}',
    noRequirements: 'Não precisa de medidas corporais, fotos ou matrícula em academia.',
    illustrationNote: 'Ilustração editorial para Repnotch.',
    offPlanTitle: 'Nenhum treino de máquinas planejado',
    offPlanBody:
      'Comece o circuito de máquinas de corpo inteiro quando quiser. Cardio é opcional e separado.',
    weekMachineSummary: '{full} de {target} treinos',
    weekMachineNoTarget: '{full} treinos',
    startMachine: 'Iniciar treino de máquinas',
    optionalCardio: 'Cardio opcional',
    optionalCardioBody: 'Caminhada, esteira, bicicleta ergométrica ou elíptico. Só se você quiser.',
    addCardio: 'Adicionar cardio',
    recentActivity: 'Atividade recente',
    historyLink: 'Histórico',
    cardioPending:
      '{count, plural, one {# atividade aguardando sincronização} other {# atividades aguardando sincronização}}',
    cardioReview:
      '{count, plural, one {# registro de cardio precisa de revisão} other {# registros de cardio precisam de revisão}}',
    reviewCardio: 'Revisar cardio',
    cardioSaved: 'Cardio salvo.',
    noCardioYet: 'Nenhum cardio registrado. Adicione apenas se quiser.',
    cardioReviewLink: 'Revisar em Configurações → Importações',
    gym: 'Academia',
    legacySavedToAccount: 'Salvo na sua conta (confirmação legada por ID exato)',
  },
  cardio: {
    ...en.cardio,
    title: 'Adicionar cardio opcional',
    intro: 'Registre apenas o que você fez. Pule qualquer medição que não saiba.',
    formIntro: 'A duração real é obrigatória. Distância e ajustes da máquina são opcionais.',
    close: 'Fechar',
    walk: 'Caminhada',
    treadmill: 'Esteira',
    bike: 'Bicicleta ergométrica',
    elliptical: 'Elíptico',
    walkHint: 'Caminhada ao ar livre ou interna',
    treadmillHint: 'Esteira interna',
    bikeHint: 'Bicicleta ergométrica',
    ellipticalHint: 'Elíptico',
    changeActivity: 'Alterar atividade',
    minutes: 'Duração (minutos)',
    minutesPlaceholder: 'Minutos reais',
    minutesInvalid: 'Informe minutos reais de 0,02 a 1440 com no máximo duas casas decimais.',
    minutesRequired: 'Informe a duração real em minutos.',
    distance: 'Distância (opcional)',
    distancePlaceholder: 'Não medida',
    unit: 'Unidade',
    mi: 'mi',
    km: 'km',
    distanceInvalid: 'Informe uma distância medida de 0,001 a 500.',
    date: 'Data',
    dateInvalid: 'Escolha hoje ou uma data anterior.',
    moreDetails: 'Mais detalhes (opcional)',
    startTime: 'Hora de início (opcional)',
    startTimeHint: 'Deixe em branco se souber apenas a data. Nenhum horário será adivinhado.',
    startTimeAmbiguous:
      'Esse horário ocorre duas vezes nesta data. Escolha outro horário ou deixe em branco.',
    startTimeGap: 'Esse horário não existe nesta data. Escolha outro horário ou deixe em branco.',
    startTimeFuture: 'Hora de início mais duração não pode estar no futuro.',
    gym: 'Academia (opcional)',
    noGym: 'Sem academia',
    gymHint: 'Escolha uma academia apenas se esteve lá. Nunca é inferida depois.',
    speed: 'Velocidade',
    incline: 'Inclinação (%)',
    resistance: 'Nível de resistência',
    notMeasured: 'Não medido',
    speedInvalid: 'Informe uma velocidade acima de 0 até {max}.',
    inclineInvalid: 'Informe uma inclinação de -15 a 40 com uma casa decimal.',
    resistanceInvalid: 'Informe um nível de resistência inteiro de 1 a 100.',
    save: 'Salvar cardio',
    saving: 'Salvando…',
    discard: 'Descartar este registro',
    saveError: 'Não foi possível salvar este cardio neste dispositivo. Tente novamente.',
    saved: 'Cardio salvo.',
    distanceConverted:
      'Convertido de {from}; a distância física é mantida. Edite o número para registrar uma nova medição.',
    speedConverted: 'Convertido de {from}. Edite o número para registrar uma nova medição.',
  },
  sync: {
    ...en.sync,
    kindCardio: 'Cardio',
    reviewStatus: 'Precisa de revisão',
    resolvedStatus: 'Revisão resolvida',
    reviewRequired:
      '{count, plural, one {# item precisa de revisão} other {# itens precisam de revisão}}',
    reviewHelp:
      'Esta atividade pode se sobrepor a um registro existente. Nada foi mesclado. Revise antes de contar como confirmada.',
    openReview: 'Abrir revisões',
    receiptNotFound:
      'Ainda não salvo no servidor. Tente novamente este item; o ID da operação e os detalhes não mudam.',
    receiptFailed:
      'Não foi possível verificar o status de salvamento. Ele continua pendente neste dispositivo. Tente novamente quando estiver online.',
    receiptAccountChanged: 'A conta mudou. Entre novamente antes de verificar este item.',
    receiptStaleGeneration:
      'Este item pertence a uma geração de conta anterior e não foi confirmado. Não será repetido automaticamente. Baixe uma cópia de recuperação e revise antes de continuar.',
    receiptConflict:
      'Já existe uma cópia salva com este ID de operação e detalhes diferentes, então não foi confirmada. Baixe uma cópia de recuperação e revise em vez de tentar novamente.',
    receiptUnverified:
      'O servidor tem uma cópia salva, mas não conseguiu verificar a correspondência canônica exata. Não conta como confirmada.',
    receiptUnverifiedUnknown:
      'Não foi possível derivar a impressão digital canônica exata, então não pode contar como confirmada. Exporte uma cópia de recuperação antes de continuar.',
    receiptLegacyConfirmed:
      'Confirmado no servidor pelo recibo legado de ID exato. O item v1 original não tem impressão digital canônica.',
    staleGenerationHelp:
      'Capturado antes de uma restauração de conta. Baixe uma cópia de recuperação e revise em Sincronização e recuperação.',
    conflictHelp:
      'Este ID de operação já foi salvo com detalhes diferentes. Baixe uma cópia de recuperação e revise.',
    technicalDetails: 'Detalhes técnicos',
  },
  details: {
    ...en.details,
    chooserLabel: 'Escolha esta máquina exata',
    chooserHint:
      'Apenas equipamentos desta academia para esta variante são listados. Máquinas exatas usadas recentemente primeiro; escolha a unidade física que está usando.',
    choiceSeat: 'Assento {value}',
    choiceNoDetails: 'Nenhum detalhe salvo ainda',
    choiceCurrent: 'Selecionada',
    useWithoutIdentifying: 'Usar sem identificar',
    aliasLabel: 'Apelido (opcional)',
    aliasPlaceholder: 'ex.: Perto da janela (máx. 60 caracteres)',
  },
  preferences: {
    ...en.preferences,
    daysHelp:
      'Escolha os dias da semana para planejar sessões de máquinas de corpo inteiro. Outros dias ainda permitem iniciar um treino de máquinas; cardio é sempre opcional.',
    walkTitle: 'Preferência de cardio opcional (antiga meta de caminhada)',
    walkEnabled: 'Mostrar uma meta diária pessoal de caminhada (opcional)',
    summaryDaysNone:
      'Sem dias de treino planejados; você ainda pode iniciar um treino de máquinas em qualquer dia.',
  },
  session: {
    ...en.session,
    unidentifiedMachine: 'Nenhuma máquina identificada',
    unidentifiedWhy:
      'A carga começa em branco. Escolha a máquina exata ou continue sem identificá-la.',
  },

  machineProgress: {
    ...en.machineProgress,
    cardioTitle: 'Cardio opcional',
    cardioIntro:
      'Duração registrada por atividade e data local. A distância só é exibida quando foi medida; nenhuma meta ou total é presumido.',
    cardioEmpty: 'Nenhum cardio registrado neste período. Cardio é opcional.',
    cardioDate: 'Data',
    cardioDurationColumn: 'Duração',
    cardioDistanceColumn: 'Distância',
    cardioNotMeasured: 'Não medida',
    cardioGroupSummary: '{count, plural, one {# registro} other {# registros}} · {duration}',
    cardioGroupDistance: 'Distância medida {distance}',
    cardioGroupNoDistance: 'Sem distância medida',
    cardioConverted: '≈ {value}',
    walkGoalOptIn:
      'A meta antiga de caminhada está ativada (opcional): {goal}. Não é usada nos totais de progresso.',
  },
};
