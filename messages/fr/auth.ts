import { auth as english } from '../en/auth';
import type { MessageShape } from '@/i18n/message-types';

export const auth = {
  brand: {
    eyebrow: 'Carnet d’entraînement centré machines',
    title: 'Connais ta machine. Garde ta progression.',
    body: 'Mémorise l’assise, les coussins et les vraies goupilles de chaque machine physique. Cardio facultatif, sauvegardes honnêtes et récupération hors ligne — sur ton propre serveur.',
    note: 'Libre et open source · Auto-hébergé · Cardio facultatif, jamais d’objectif de marche quotidien.',
  },
  login: {
    title: 'Connexion',
    description: 'Accédez à votre carnet d’entraînement.',
    submit: 'Se connecter',
    submitting: 'Connexion...',
    demoTitle: 'Compte démo',
    demoSubmit: 'Entrer en démo',
    noAccount: 'Pas encore de compte ?',
    createAccount: 'En créer un',
    error: 'Erreur de connexion.',
  },
  signup: {
    title: 'Créer un compte',
    description: 'Commencez à suivre vos entraînements.',
    submit: 'Créer le compte',
    submitting: 'Création du compte...',
    hasAccount: 'Déjà un compte ?',
    signIn: 'Se connecter',
    error: 'Erreur lors de l’inscription.',
  },
  logout: 'Se déconnecter',
  logoutFailed: 'Déconnexion impossible. Vous êtes toujours connecté ; réessayez.',
  validation: {
    invalidEmail: 'Email invalide',
    nameRequired: 'Nom requis',
    passwordRequired: 'Mot de passe requis',
    passwordMin: 'Le mot de passe doit contenir au moins 8 caractères',
  },
} satisfies MessageShape<typeof english>;
