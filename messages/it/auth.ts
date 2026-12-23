import { auth as english } from '../en/auth';
import type { MessageShape } from '@/i18n/message-types';

export const auth = {
  brand: {
    eyebrow: 'Allenamento di forza',
    title: 'Registra gli allenamenti alle macchine.',
    body: 'Annota le serie, cronometra i recuperi e scopri quale macchina usare dopo. Confronta carichi e ripetizioni tra una sessione e l’altra. Aggiungi il cardio quando vuoi.',
    note: 'Gratuito e open source. Puoi installare Repnotch sul tuo server.',
  },
  login: {
    title: 'Accedi',
    description: 'Riprendi da dove avevi lasciato.',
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
    description: 'Salva le serie e segui i tuoi progressi.',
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
