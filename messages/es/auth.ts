import { auth as english } from '../en/auth';
import type { MessageShape } from '@/i18n/message-types';

export const auth = {
  brand: {
    eyebrow: 'Entrenamiento de fuerza',
    title: 'Registra tus entrenamientos en máquinas.',
    body: 'Anota tus series, mide tus descansos y consulta qué máquina toca después. Compara el peso y las repeticiones de cada sesión. Añade cardio cuando quieras.',
    note: 'Gratis y de código abierto. Puedes alojar Repnotch en tu propio servidor.',
  },
  login: {
    title: 'Iniciar sesión',
    description: 'Continúa donde lo dejaste.',
    submit: 'Iniciar sesión',
    submitting: 'Iniciando sesión...',
    demoTitle: 'Cuenta de demostración',
    demoSubmit: 'Entrar con la demo',
    noAccount: '¿Aún no tienes cuenta?',
    createAccount: 'Crea una',
    error: 'Error al iniciar sesión.',
  },
  signup: {
    title: 'Crear cuenta',
    description: 'Guarda tus series y sigue tu progreso.',
    submit: 'Crear cuenta',
    submitting: 'Creando cuenta...',
    hasAccount: '¿Ya tienes una cuenta?',
    signIn: 'Iniciar sesión',
    error: 'Error al crear la cuenta.',
  },
  logout: 'Cerrar sesión',
  logoutFailed: 'No se pudo cerrar la sesión. Tu sesión sigue abierta; inténtalo de nuevo.',
  validation: {
    invalidEmail: 'Correo electrónico no válido',
    nameRequired: 'El nombre es obligatorio',
    passwordRequired: 'La contraseña es obligatoria',
    passwordMin: 'La contraseña debe tener al menos 8 caracteres',
  },
} satisfies MessageShape<typeof english>;
