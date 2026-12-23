import { auth as english } from '../en/auth';
import type { MessageShape } from '@/i18n/message-types';

export const auth = {
  brand: {
    eyebrow: 'Musculation',
    title: 'Suivez vos séances sur machines.',
    body: 'Notez vos séries, chronométrez vos pauses et voyez quelle machine utiliser ensuite. Comparez les charges et les répétitions d’une séance à l’autre. Ajoutez du cardio si vous le souhaitez.',
    note: 'Gratuit et open source. Vous pouvez héberger Repnotch sur votre propre serveur.',
  },
  login: {
    title: 'Connexion',
    description: 'Reprenez là où vous en étiez.',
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
    description: 'Enregistrez vos séries et suivez vos progrès.',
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
