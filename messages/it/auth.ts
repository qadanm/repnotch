import { auth as english } from '../en/auth';
import type { MessageShape } from '@/i18n/message-types';

export const auth = {
  brand: {
    eyebrow: 'Diario di allenamento per macchine',
    title: 'Conosci la tua macchina. Conserva i tuoi progressi.',
    body: 'Ricorda sedile, imbottiture e perni reali di ogni macchina fisica. Cardio facoltativo, salvataggi onesti e recupero offline — su un server tuo.',
    note: 'Gratis e open source · Self-hosted · Cardio facoltativo, mai un obiettivo giornaliero di camminata.',
  },
  login: {
    title: 'Accedi',
    description: 'Accedi al tuo diario di allenamento.',
    submit: 'Accedi',
    submitting: 'Accesso in corso...',
    demoTitle: 'Account demo',
    demoSubmit: 'Entra con la demo',
    noAccount: 'Non hai ancora un account?',
    createAccount: 'Creane uno',
    error: 'Errore di accesso.',
  },
  signup: {
    title: 'Crea account',
    description: 'Inizia a registrare i tuoi allenamenti.',
    submit: 'Crea account',
    submitting: 'Creazione account...',
    hasAccount: 'Hai già un account?',
    signIn: 'Accedi',
    error: 'Errore di registrazione.',
  },
  logout: 'Esci',
  logoutFailed: 'Impossibile uscire. La sessione è ancora aperta; riprova.',
  validation: {
    invalidEmail: 'Email non valida',
    nameRequired: 'Il nome è obbligatorio',
    passwordRequired: 'La password è obbligatoria',
    passwordMin: 'La password deve contenere almeno 8 caratteri',
  },
} satisfies MessageShape<typeof english>;
