import { auth as english } from '../en/auth';
import type { MessageShape } from '@/i18n/message-types';

export const auth = {
  brand: {
    eyebrow: 'Силовые тренировки',
    title: 'Ведите дневник тренировок на тренажёрах.',
    body: 'Записывайте подходы, засекайте время отдыха и смотрите, какой тренажёр следующий. Сравнивайте вес и число повторений на разных тренировках. При желании добавляйте кардио.',
    note: 'Repnotch бесплатен, а его исходный код открыт. Приложение можно установить на свой сервер.',
  },
  login: {
    title: 'Вход',
    description: 'Продолжайте с того места, где остановились.',
    submit: 'Войти',
    submitting: 'Вход...',
    demoTitle: 'Демо-аккаунт',
    demoSubmit: 'Войти в демо',
    noAccount: 'Ещё нет аккаунта?',
    createAccount: 'Создать',
    error: 'Не удалось войти.',
  },
  signup: {
    title: 'Создание аккаунта',
    description: 'Записывайте подходы и следите за прогрессом.',
    submit: 'Создать аккаунт',
    submitting: 'Создание аккаунта...',
    hasAccount: 'Уже есть аккаунт?',
    signIn: 'Войти',
    error: 'Не удалось зарегистрироваться.',
  },
  logout: 'Выйти',
  logoutFailed: 'Не удалось выйти. Вы всё ещё в системе; повторите попытку.',
  validation: {
    invalidEmail: 'Введите корректный адрес эл. почты',
    nameRequired: 'Введите имя',
    passwordRequired: 'Введите пароль',
    passwordMin: 'Пароль должен содержать не менее 8 символов',
  },
} satisfies MessageShape<typeof english>;
