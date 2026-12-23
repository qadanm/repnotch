import { auth as english } from '../en/auth';
import type { MessageShape } from '@/i18n/message-types';

export const auth = {
  brand: {
    eyebrow: 'Krafttraining',
    title: 'Halte dein Training an Geräten fest.',
    body: 'Trag deine Sätze ein, nutze den Pausentimer und sieh, welches Gerät als Nächstes dran ist. Vergleiche Gewichte und Wiederholungen über mehrere Einheiten hinweg. Wenn du möchtest, ergänze dein Training mit Cardio.',
    note: 'Kostenlos und quelloffen. Du kannst Repnotch auf deinem eigenen Server betreiben.',
  },
  login: {
    title: 'Anmelden',
    description: 'Mach da weiter, wo du aufgehört hast.',
    submit: 'Anmelden',
    submitting: 'Anmeldung läuft...',
    demoTitle: 'Demo-Account',
    demoSubmit: 'Als Demo anmelden',
    noAccount: 'Noch kein Account?',
    createAccount: 'Erstellen',
    error: 'Anmeldefehler.',
  },
  signup: {
    title: 'Account erstellen',
    description: 'Speichere deine Sätze und verfolge deine Fortschritte.',
    submit: 'Account erstellen',
    submitting: 'Account wird erstellt...',
    hasAccount: 'Bereits ein Account?',
    signIn: 'Anmelden',
    error: 'Registrierungsfehler.',
  },
  logout: 'Abmelden',
  logoutFailed:
    'Abmeldung fehlgeschlagen. Du bist weiterhin angemeldet; versuche es erneut, wenn du online bist.',
  validation: {
    invalidEmail: 'Ungültige E-Mail',
    nameRequired: 'Name erforderlich',
    passwordRequired: 'Passwort erforderlich',
    passwordMin: 'Passwort muss mindestens 8 Zeichen lang sein',
  },
} satisfies MessageShape<typeof english>;
