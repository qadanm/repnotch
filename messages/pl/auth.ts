import { auth as english } from '../en/auth';
import type { MessageShape } from '@/i18n/message-types';

export const auth = {
  brand: {
    eyebrow: 'Trening siłowy',
    title: 'Zapisuj treningi na maszynach.',
    body: 'Notuj serie, odmierzaj czas przerw i sprawdzaj, która maszyna jest następna. Porównuj obciążenia i liczbę powtórzeń z kolejnych treningów. Dodawaj cardio, kiedy chcesz.',
    note: 'Bezpłatna aplikacja z otwartym kodem. Możesz uruchomić Repnotch na własnym serwerze.',
  },
  login: {
    title: 'Zaloguj się',
    description: 'Wróć do ostatniego treningu.',
    submit: 'Zaloguj się',
    submitting: 'Logowanie...',
    demoTitle: 'Konto demo',
    demoSubmit: 'Zaloguj się jako demo',
    noAccount: 'Nie masz jeszcze konta?',
    createAccount: 'Załóż je',
    error: 'Błąd logowania.',
  },
  signup: {
    title: 'Załóż konto',
    description: 'Zapisuj serie i obserwuj swoje postępy.',
    submit: 'Załóż konto',
    submitting: 'Zakładanie konta...',
    hasAccount: 'Masz już konto?',
    signIn: 'Zaloguj się',
    error: 'Błąd rejestracji.',
  },
  logout: 'Wyloguj się',
  logoutFailed: 'Nie udało się wylogować. Sesja jest nadal aktywna; spróbuj ponownie.',
  validation: {
    invalidEmail: 'Nieprawidłowy adres e-mail',
    nameRequired: 'Imię jest wymagane',
    passwordRequired: 'Hasło jest wymagane',
    passwordMin: 'Hasło musi mieć co najmniej 8 znaków',
  },
} satisfies MessageShape<typeof english>;
