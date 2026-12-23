import { auth as english } from '../en/auth';
import type { MessageShape } from '@/i18n/message-types';

export const auth = {
  brand: {
    eyebrow: 'Krachttraining',
    title: 'Houd je trainingen op toestellen bij.',
    body: 'Noteer je sets, houd je rusttijd bij en zie welk toestel aan de beurt is. Vergelijk gewichten en herhalingen van verschillende trainingen. Voeg cardio toe wanneer je wilt.',
    note: 'Gratis en open source. Je kunt Repnotch op je eigen server draaien.',
  },
  login: {
    title: 'Inloggen',
    description: 'Ga verder waar je gebleven was.',
    submit: 'Inloggen',
    submitting: 'Inloggen...',
    demoTitle: 'Demo-account',
    demoSubmit: 'Inloggen als demo',
    noAccount: 'Nog geen account?',
    createAccount: 'Maak er een aan',
    error: 'Fout bij inloggen.',
  },
  signup: {
    title: 'Account aanmaken',
    description: 'Sla je sets op en volg je vooruitgang.',
    submit: 'Account aanmaken',
    submitting: 'Account aanmaken...',
    hasAccount: 'Heb je al een account?',
    signIn: 'Inloggen',
    error: 'Fout bij registreren.',
  },
  logout: 'Uitloggen',
  logoutFailed: 'Uitloggen is niet gelukt. Je bent nog ingelogd; probeer het opnieuw.',
  validation: {
    invalidEmail: 'Ongeldig e-mailadres',
    nameRequired: 'Naam is verplicht',
    passwordRequired: 'Wachtwoord is verplicht',
    passwordMin: 'Het wachtwoord moet minstens 8 tekens bevatten',
  },
} satisfies MessageShape<typeof english>;
