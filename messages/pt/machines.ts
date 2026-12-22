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
  },
};
