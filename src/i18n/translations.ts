import { LanguageCode } from '../types/blou';

export interface TranslationStrings {
  slogan: string;
  nav: {
    home: string;
    chats: string;
    circles: string;
    live: string;
    profile: string;
  };
  auth: {
    loginTitle: string;
    registerTitle: string;
    verifyTitle: string;
    forgotTitle: string;
    firstName: string;
    lastName: string;
    username: string;
    email: string;
    phoneOptional: string;
    country: string;
    cityOptional: string;
    password: string;
    confirmPassword: string;
    signIn: string;
    createAccount: string;
    continueWithGoogle: string;
    forgotPassword: string;
    verifyCodeLabel: string;
    verifyButton: string;
    resendCode: string;
    resetPassword: string;
    newPassword: string;
    haveAccount: string;
    noAccount: string;
    backToLogin: string;
    countrySubtitle: string;
    countrySearchPlaceholder: string;
    detectCountry: string;
    noCountryFound: string;
  };
  home: {
    searchPlaceholder: string;
    searchHint: string;
    quickActions: string;
    newChat: string;
    newCircle: string;
    newCommunity: string;
    recentChats: string;
    myCommunities: string;
    noResults: string;
    scanQr: string;
  };
  chats: {
    title: string;
    selectConversation: string;
    selectHint: string;
    typeMessage: string;
    send: string;
    replyingTo: string;
    editingMessage: string;
    pinnedMessages: string;
    starredMessages: string;
    searchInChat: string;
    typing: string;
    offlineQueue: string;
    online: string;
    offline: string;
    reconnecting: string;
    callAudio: string;
    callVideo: string;
    emptyList: string;
    noMessages: string;
    voiceNote: string;
    recording: string;
    forwardTo: string;
    deleteForAll: string;
    deleteForMe: string;
  };
  circles: {
    title: string;
    subtitle: string;
    createCircle: string;
    searchPlaceholder: string;
    myCircles: string;
    discover: string;
    name: string;
    description: string;
    cover: string;
    uploadCover: string;
    changeCover: string;
    removeCover: string;
    category: string;
    categorySubtitle: string;
    searchCategory: string;
    noCategoryFound: string;
    accentColor: string;
    privacy: string;
    privacyLabels: {
      private: string;
      hidden: string;
      discoverable: string;
    };
    privacyDescs: {
      private: string;
      hidden: string;
      discoverable: string;
    };
    categories: {
      education: string;
      technology: string;
      entrepreneurship: string;
      culture: string;
      business: string;
      wellness: string;
      community: string;
      general: string;
    };
    categoryDescs: {
      education: string;
      technology: string;
      entrepreneurship: string;
      culture: string;
      business: string;
      wellness: string;
      community: string;
      general: string;
    };
    tabs: {
      publications: string;
      files: string;
      activities: string;
      members: string;
    };
    membersCount: string;
    memberSingular: string;
    join: string;
    leave: string;
    deleteCircle: string;
    backToCircles: string;
    emptyMyCircles: string;
    emptyDiscover: string;
  };
  communities: {
    title: string;
    create: string;
    name: string;
    description: string;
    category: string;
    channels: string;
    members: string;
    inviteLink: string;
    copyInvite: string;
    addChannel: string;
    leave: string;
    join: string;
    empty: string;
    categories: {
      education: string;
      technology: string;
      entrepreneurship: string;
      entertainment: string;
      business: string;
      general: string;
    };
  };
  profile: {
    title: string;
    blouId: string;
    editProfile: string;
    save: string;
    bio: string;
    settings: string;
    account: string;
    privacy: string;
    notifications: string;
    appearance: string;
    language: string;
    languageSubtitle: string;
    searchLanguage: string;
    noLanguageFound: string;
    country: string;
    countryUpdated: string;
    storageAndConnect: string;
    help: string;
    about: string;
    logout: string;
    lightMode: string;
    darkMode: string;
    blouConnect: string;
    blouConnectDesc: string;
    exportData: string;
    deleteAccount: string;
    devices: string;
    blockedUsers: string;
    biometricBlouId: string;
    biometricSubtitle: string;
    biometricConfigure: string;
    biometricEnable: string;
    biometricDisable: string;
    biometricReconfigure: string;
    biometricConfigured: string;
    biometricReady: string;
    biometricSecureMention: string;
    biometricNativeIntegrationNeeded: string;
  };
  live: {
    title: string;
    subtitle: string;
    startLive: string;
    prepareTitle: string;
    liveNow: string;
    discoverCreators: string;
    popularLives: string;
    upcomingLives: string;
    myLives: string;
    invitationsTitle: string;
    searchPlaceholder: string;
    allCategories: string;
    fieldTitle: string;
    fieldDescription: string;
    fieldCategory: string;
    fieldCover: string;
    fieldVisibility: string;
    fieldMode: string;
    visibilityPublic: string;
    visibilityPublicDesc: string;
    visibilityPrivate: string;
    visibilityPrivateDesc: string;
    modeSolo: string;
    modeSoloDesc: string;
    modeGuests: string;
    modeGuestsDesc: string;
    mediaCheckTitle: string;
    checkDevices: string;
    startMyLive: string;
    scheduleLive: string;
    savePreparing: string;
    follow: string;
    following: string;
    share: string;
    report: string;
    remindMe: string;
    reminded: string;
    viewers: string;
    viewerSingular: string;
    followers: string;
    storiesTitle: string;
    addStory: string;
    myStory: string;
    whatsNew: string;
    liveChannels: string;
    popularCreators: string;
    eventsTitle: string;
    cheerLabel: string;
    shareWithFriend: string;
    welcomePrefix: string;
    emptyLiveNow: string;
    emptyPopular: string;
    emptyUpcoming: string;
    emptyCreators: string;
    emptyStories: string;
    categories: {
      education: string;
      technology: string;
      entrepreneurship: string;
      culture: string;
      entertainment: string;
      business: string;
      wellness: string;
      gaming: string;
      news: string;
      general: string;
    };
    statuses: {
      PREPARING: string;
      SCHEDULED: string;
      LIVE: string;
      PAUSED: string;
      ENDED: string;
      CANCELLED: string;
    };
  };
  common: {
    loading: string;
    error: string;
    retry: string;
    cancel: string;
    confirm: string;
    close: string;
    copy: string;
    copied: string;
    add: string;
    sendMessage: string;
    share: string;
    delete: string;
    edit: string;
  };
}

export const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  fr: 'Français',
  en: 'English',
  es: 'Español',
  pt: 'Português',
  sw: 'Kiswahili',
};

const fr: TranslationStrings = {
  slogan: 'Connecter autrement.',
  nav: {
    home: 'Accueil',
    chats: 'Discussions',
    circles: 'Circles',
    live: 'LIVE',
    profile: 'Profil',
  },
  auth: {
    loginTitle: 'Connexion à BLOU',
    registerTitle: 'Créer un compte BLOU',
    verifyTitle: 'Vérifier votre email',
    forgotTitle: 'Mot de passe oublié',
    firstName: 'Prénom',
    lastName: 'Nom',
    username: "Nom d'utilisateur BLOU (@)",
    email: 'Adresse email',
    phoneOptional: 'Téléphone (facultatif)',
    country: 'Pays',
    cityOptional: 'Ville (facultatif)',
    password: 'Mot de passe',
    confirmPassword: 'Confirmer le mot de passe',
    signIn: 'Se connecter',
    createAccount: 'Créer mon compte',
    continueWithGoogle: 'Continuer avec Google',
    forgotPassword: 'Mot de passe oublié ?',
    verifyCodeLabel: 'Code à 6 chiffres',
    verifyButton: 'Vérifier et activer',
    resendCode: 'Renvoyer le code',
    resetPassword: 'Réinitialiser le mot de passe',
    newPassword: 'Nouveau mot de passe',
    haveAccount: 'Déjà un compte ?',
    noAccount: 'Nouveau sur BLOU ?',
    backToLogin: 'Retour à la connexion',
    countrySubtitle: 'Sélectionnez votre pays et indicatif international',
    countrySearchPlaceholder: 'Rechercher un pays, code ISO ou indicatif (+243)...',
    detectCountry: 'Détecter',
    noCountryFound: 'Aucun pays trouvé pour cette recherche.',
  },
  home: {
    searchPlaceholder: 'Rechercher @username, nom ou téléphone...',
    searchHint: 'Recherche internationale BLOU ID',
    quickActions: 'Actions rapides',
    newChat: 'Nouvelle discussion',
    newCircle: 'Créer un Circle',
    newCommunity: 'Créer une communauté',
    recentChats: 'Discussions récentes',
    myCommunities: 'Communautés actives',
    noResults: 'Aucun utilisateur trouvé pour cette recherche.',
    scanQr: 'QR Code',
  },
  chats: {
    title: 'Discussions',
    selectConversation: 'Sélectionnez une discussion',
    selectHint: 'Choisissez une conversation ou recherchez un BLOU ID pour commencer.',
    typeMessage: 'Écrire un message…',
    send: 'Envoyer',
    replyingTo: 'En réponse à',
    editingMessage: 'Modification du message',
    pinnedMessages: 'Messages épinglés',
    starredMessages: 'Messages favoris',
    searchInChat: 'Rechercher dans la conversation',
    typing: 'écrit...',
    offlineQueue: 'En attente de synchronisation',
    online: 'Connecté',
    offline: 'Hors connexion',
    reconnecting: 'Reconnexion...',
    callAudio: 'Appel audio',
    callVideo: 'Appel vidéo',
    emptyList: 'Aucune discussion pour le moment.',
    noMessages: 'Aucun message dans cette conversation.',
    voiceNote: 'Message vocal',
    recording: 'Enregistrement...',
    forwardTo: 'Transférer vers',
    deleteForAll: 'Supprimer pour tous',
    deleteForMe: 'Supprimer pour moi',
  },
  circles: {
    title: 'Circles',
    subtitle: 'Espaces communautaires par publications · Sans messagerie instantanée',
    createCircle: 'Créer un Circle',
    searchPlaceholder: 'Rechercher un Circle...',
    myCircles: 'Mes Circles',
    discover: 'Découvrir',
    name: 'Nom du Circle',
    description: 'Description',
    cover: 'Image de couverture',
    uploadCover: 'Ajouter une couverture',
    changeCover: 'Changer',
    removeCover: 'Retirer',
    category: 'Catégorie',
    categorySubtitle: 'Sélectionnez la thématique principale de ce Circle',
    searchCategory: 'Rechercher une catégorie...',
    noCategoryFound: 'Aucune catégorie trouvée.',
    accentColor: "Couleur d'identification",
    privacy: 'Confidentialité',
    privacyLabels: {
      private: 'PRIVÉ',
      hidden: 'CACHÉ',
      discoverable: 'DÉCOUVRABLE',
    },
    privacyDescs: {
      private: 'Visible aux membres uniquement, accès sur invitation.',
      hidden: 'Invisible dans les recherches publiques, cercle restreint.',
      discoverable: 'Visible dans la recherche BLOU Circles, libre d’accès.',
    },
    categories: {
      education: 'Éducation',
      technology: 'Technologie',
      entrepreneurship: 'Entrepreneuriat',
      culture: 'Culture & Arts',
      business: 'Entreprises',
      wellness: 'Bien-être',
      community: 'Communauté',
      general: 'Général',
    },
    categoryDescs: {
      education: 'Cours, recherches, notes de lecture et groupes d’étude.',
      technology: 'Développement, IA, ingénierie, cybersécurité et produit.',
      entrepreneurship: 'Projets, startups, retours d’expérience et mentors.',
      culture: 'Design, photographie, musique, littérature et création.',
      business: 'Stratégie, finance, management et réseaux professionnels.',
      wellness: 'Santé, sport, équilibre de vie et développement personnel.',
      community: 'Associations, collectifs locaux, alumni et entraide.',
      general: 'Publications transversales et thématiques ouvertes.',
    },
    tabs: {
      publications: 'PUBLICATIONS',
      files: 'FICHIERS',
      activities: 'ACTIVITÉS',
      members: 'MEMBRES',
    },
    membersCount: 'membres',
    memberSingular: 'membre',
    join: 'Rejoindre',
    leave: 'Quitter',
    deleteCircle: 'Supprimer le Circle',
    backToCircles: 'Retour aux Circles',
    emptyMyCircles: 'Vous ne faites encore partie d’aucun Circle.',
    emptyDiscover: 'Aucun Circle découvrable trouvé.',
  },
  communities: {
    title: 'Communautés',
    create: 'Créer une communauté',
    name: 'Nom de la communauté',
    description: 'Description',
    category: 'Catégorie',
    channels: 'Salons',
    members: 'Membres',
    inviteLink: "Lien d'invitation",
    copyInvite: 'Copier le lien',
    addChannel: 'Ajouter un salon',
    leave: 'Quitter',
    join: 'Rejoindre',
    empty: 'Aucune communauté trouvée.',
    categories: {
      education: 'Éducation',
      technology: 'Technologie',
      entrepreneurship: 'Entrepreneuriat',
      entertainment: 'Divertissement',
      business: 'Entreprises',
      general: 'Discussions générales',
    },
  },
  profile: {
    title: 'Profil',
    blouId: 'Mon BLOU ID',
    editProfile: 'Modifier le profil',
    save: 'Enregistrer',
    bio: 'Biographie',
    settings: 'Paramètres',
    account: 'Compte',
    privacy: 'Confidentialité',
    notifications: 'Notifications',
    appearance: 'Apparence',
    language: 'Langue',
    languageSubtitle: 'Choisissez la langue de l’interface BLOU',
    searchLanguage: 'Rechercher une langue...',
    noLanguageFound: 'Aucune langue trouvée.',
    country: 'Pays',
    countryUpdated: 'Pays mis à jour.',
    storageAndConnect: 'Stockage & BLOU Connect',
    help: 'Aide',
    about: 'À propos de BLOU',
    logout: 'Déconnexion',
    lightMode: 'Mode clair',
    darkMode: 'Mode sombre',
    blouConnect: 'Mode économie de données BLOU Connect',
    blouConnectDesc: 'Compresse les images avant envoi, réduit la qualité vidéo et active le téléchargement manuel des médias.',
    exportData: 'Exporter mes données (JSON)',
    deleteAccount: 'Supprimer mon compte',
    devices: 'Appareils & sessions',
    blockedUsers: 'Utilisateurs bloqués',
    biometricBlouId: 'BLOU ID',
    biometricSubtitle: 'Votre visage devient votre clé d’accès.',
    biometricConfigure: 'Configurer BLOU ID',
    biometricEnable: 'Activer BLOU ID',
    biometricDisable: 'Désactiver BLOU ID',
    biometricReconfigure: 'Reconfigurer',
    biometricConfigured: 'BLOU ID CONFIGURÉ',
    biometricReady: 'Votre accès biométrique est prêt.',
    biometricSecureMention: 'La biométrie est gérée de manière sécurisée par l’appareil. Aucune donnée faciale n’est stockée sur nos serveurs.',
    biometricNativeIntegrationNeeded: 'Environnement web actuel : API WebAuthn / Biométrie native prête pour intégration mobile/native.',
  },
  live: {
    title: 'BLOU LIVE',
    subtitle: 'Directs vidéo interactifs en solo ou avec invités',
    startLive: 'Démarrer un LIVE',
    prepareTitle: 'Préparer un LIVE',
    liveNow: 'En direct maintenant',
    discoverCreators: 'Créateurs à découvrir',
    popularLives: 'Lives populaires',
    upcomingLives: 'Prochains directs',
    myLives: 'Mes directs & préparations',
    invitationsTitle: 'Invitations à rejoindre un LIVE',
    searchPlaceholder: 'Rechercher un créateur ou un direct...',
    allCategories: 'Toutes',
    fieldTitle: 'Titre du LIVE',
    fieldDescription: 'Description (facultative)',
    fieldCategory: 'Catégorie',
    fieldCover: 'Image de couverture (facultative)',
    fieldVisibility: 'Visibilité',
    fieldMode: 'Mode de diffusion',
    visibilityPublic: 'Public',
    visibilityPublicDesc: 'Découvrable sur BLOU LIVE par tous les membres.',
    visibilityPrivate: 'Privé',
    visibilityPrivateDesc: 'Accessible uniquement aux personnes invitées.',
    modeSolo: 'Mode Solo',
    modeSoloDesc: 'Vous diffusez seul face à votre audience.',
    modeGuests: 'Mode Invités',
    modeGuestsDesc: 'Invitez plusieurs participants à intervenir en direct.',
    mediaCheckTitle: 'Autorisations caméra & microphone',
    checkDevices: 'Vérifier caméra & micro',
    startMyLive: 'Démarrer mon LIVE',
    scheduleLive: 'Planifier ce LIVE',
    savePreparing: 'Enregistrer en préparation',
    follow: 'Suivre',
    following: 'Suivi',
    share: 'Partager',
    report: 'Signaler',
    remindMe: 'Me rappeler',
    reminded: 'Rappel activé',
    viewers: 'spectateurs',
    viewerSingular: 'spectateur',
    followers: 'abonnés',
    storiesTitle: 'Stories & Directs',
    addStory: 'Ajouter',
    myStory: 'Votre story',
    whatsNew: 'À la une',
    liveChannels: 'Chaînes en direct',
    popularCreators: 'Créateurs populaires',
    eventsTitle: 'Événements & Prochains directs',
    cheerLabel: 'Encourager',
    shareWithFriend: 'Partager avec un ami',
    welcomePrefix: 'Bonjour,',
    emptyLiveNow: 'Aucun direct n’est en cours en ce moment.',
    emptyPopular: 'Aucun direct populaire disponible pour le moment.',
    emptyUpcoming: 'Aucun prochain direct programmé.',
    emptyCreators: 'Aucun créateur trouvé pour cette recherche.',
    emptyStories: 'Publiez une story photo, vidéo ou texte pendant 24 h.',
    categories: {
      education: 'Éducation',
      technology: 'Technologie',
      entrepreneurship: 'Entrepreneuriat',
      culture: 'Culture & Arts',
      entertainment: 'Divertissement',
      business: 'Entreprises',
      wellness: 'Bien-être',
      gaming: 'Gaming',
      news: 'Actualités',
      general: 'Général',
    },
    statuses: {
      PREPARING: 'En préparation',
      SCHEDULED: 'Programmé',
      LIVE: 'LIVE',
      PAUSED: 'En pause',
      ENDED: 'Terminé',
      CANCELLED: 'Annulé',
    },
  },
  common: {
    loading: 'Chargement...',
    error: 'Une erreur est survenue.',
    retry: 'Réessayer',
    cancel: 'Annuler',
    confirm: 'Confirmer',
    close: 'Fermer',
    copy: 'Copier',
    copied: 'Copié',
    add: 'Ajouter',
    sendMessage: 'Envoyer un message',
    share: 'Partager',
    delete: 'Supprimer',
    edit: 'Modifier',
  },
};

const en: TranslationStrings = {
  slogan: 'Connect differently.',
  nav: {
    home: 'Home',
    chats: 'Chats',
    circles: 'Circles',
    live: 'LIVE',
    profile: 'Profile',
  },
  auth: {
    loginTitle: 'Sign in to BLOU',
    registerTitle: 'Create a BLOU account',
    verifyTitle: 'Verify your email',
    forgotTitle: 'Forgot password',
    firstName: 'First name',
    lastName: 'Last name',
    username: 'Unique BLOU username (@)',
    email: 'Email address',
    phoneOptional: 'Phone number (optional)',
    country: 'Country',
    cityOptional: 'City (optional)',
    password: 'Password',
    confirmPassword: 'Confirm password',
    signIn: 'Sign in',
    createAccount: 'Create account',
    continueWithGoogle: 'Continue with Google',
    forgotPassword: 'Forgot password?',
    verifyCodeLabel: '6-digit code',
    verifyButton: 'Verify and activate',
    resendCode: 'Resend code',
    resetPassword: 'Reset password',
    newPassword: 'New password',
    haveAccount: 'Already have an account?',
    noAccount: 'New to BLOU?',
    backToLogin: 'Back to sign in',
    countrySubtitle: 'Choose your country and international dial code',
    countrySearchPlaceholder: 'Search country, ISO code or dial code (+1)...',
    detectCountry: 'Auto-detect',
    noCountryFound: 'No country found for this search.',
  },
  home: {
    searchPlaceholder: 'Search @username, name, or phone...',
    searchHint: 'International BLOU ID search',
    quickActions: 'Quick actions',
    newChat: 'New chat',
    newCircle: 'Create a Circle',
    newCommunity: 'Create community',
    recentChats: 'Recent chats',
    myCommunities: 'Active communities',
    noResults: 'No user found for this query.',
    scanQr: 'QR Code',
  },
  chats: {
    title: 'Chats',
    selectConversation: 'Select a conversation',
    selectHint: 'Pick an existing chat or search a BLOU ID to start messaging.',
    typeMessage: 'Write a message...',
    send: 'Send',
    replyingTo: 'Replying to',
    editingMessage: 'Editing message',
    pinnedMessages: 'Pinned messages',
    starredMessages: 'Starred messages',
    searchInChat: 'Search in chat',
    typing: 'typing...',
    offlineQueue: 'Queued for sync',
    online: 'Connected',
    offline: 'Offline',
    reconnecting: 'Reconnecting...',
    callAudio: 'Audio call',
    callVideo: 'Video call',
    emptyList: 'No conversations yet.',
    noMessages: 'No messages in this conversation yet.',
    voiceNote: 'Voice message',
    recording: 'Recording...',
    forwardTo: 'Forward to',
    deleteForAll: 'Delete for everyone',
    deleteForMe: 'Delete for me',
  },
  circles: {
    title: 'Circles',
    subtitle: 'Publication-led community spaces · No instant messaging',
    createCircle: 'Create a Circle',
    searchPlaceholder: 'Search Circles...',
    myCircles: 'My Circles',
    discover: 'Discover',
    name: 'Circle name',
    description: 'Description',
    cover: 'Cover image',
    uploadCover: 'Upload cover image',
    changeCover: 'Change',
    removeCover: 'Remove',
    category: 'Category',
    categorySubtitle: 'Choose the main topic for this Circle',
    searchCategory: 'Search category...',
    noCategoryFound: 'No category found.',
    accentColor: 'Identification color',
    privacy: 'Privacy',
    privacyLabels: {
      private: 'PRIVATE',
      hidden: 'HIDDEN',
      discoverable: 'DISCOVERABLE',
    },
    privacyDescs: {
      private: 'Visible to members only, invite-only access.',
      hidden: 'Hidden from public search, invitation only.',
      discoverable: 'Visible in BLOU Circles search and open to join.',
    },
    categories: {
      education: 'Education',
      technology: 'Technology',
      entrepreneurship: 'Entrepreneurship',
      culture: 'Culture & Arts',
      business: 'Business',
      wellness: 'Wellness',
      community: 'Community',
      general: 'General',
    },
    categoryDescs: {
      education: 'Courses, research, study notes, and learning groups.',
      technology: 'Software, AI, engineering, security, and product.',
      entrepreneurship: 'Ventures, startups, founder insights, and mentoring.',
      culture: 'Design, photography, music, literature, and creative arts.',
      business: 'Strategy, finance, leadership, and professional networks.',
      wellness: 'Health, fitness, mindfulness, and personal balance.',
      community: 'Local collectives, alumni networks, and mutual aid.',
      general: 'Cross-topic publications and open interests.',
    },
    tabs: {
      publications: 'PUBLICATIONS',
      files: 'FILES',
      activities: 'ACTIVITIES',
      members: 'MEMBERS',
    },
    membersCount: 'members',
    memberSingular: 'member',
    join: 'Join',
    leave: 'Leave',
    deleteCircle: 'Delete Circle',
    backToCircles: 'Back to Circles',
    emptyMyCircles: 'You are not a member of any Circle yet.',
    emptyDiscover: 'No discoverable Circles found.',
  },
  communities: {
    title: 'Communities',
    create: 'Create community',
    name: 'Community name',
    description: 'Description',
    category: 'Category',
    channels: 'Channels',
    members: 'Members',
    inviteLink: 'Invite link',
    copyInvite: 'Copy link',
    addChannel: 'Add channel',
    leave: 'Leave',
    join: 'Join',
    empty: 'No communities found.',
    categories: {
      education: 'Education',
      technology: 'Technology',
      entrepreneurship: 'Entrepreneurship',
      entertainment: 'Entertainment',
      business: 'Business',
      general: 'General discussions',
    },
  },
  profile: {
    title: 'Profile',
    blouId: 'My BLOU ID',
    editProfile: 'Edit profile',
    save: 'Save',
    bio: 'Biography',
    settings: 'Settings',
    account: 'Account',
    privacy: 'Privacy',
    notifications: 'Notifications',
    appearance: 'Appearance',
    language: 'Language',
    languageSubtitle: 'Choose the display language for BLOU',
    searchLanguage: 'Search language...',
    noLanguageFound: 'No language found.',
    country: 'Country',
    countryUpdated: 'Country updated.',
    storageAndConnect: 'Storage & BLOU Connect',
    help: 'Help',
    about: 'About BLOU',
    logout: 'Sign out',
    lightMode: 'Light mode',
    darkMode: 'Dark mode',
    blouConnect: 'BLOU Connect Data Saver',
    blouConnectDesc: 'Compresses images before upload, reduces video quality, and switches media to manual download.',
    exportData: 'Export my data (JSON)',
    deleteAccount: 'Delete account',
    devices: 'Devices & sessions',
    blockedUsers: 'Blocked users',
    biometricBlouId: 'BLOU ID',
    biometricSubtitle: 'Your face becomes your access key.',
    biometricConfigure: 'Configure BLOU ID',
    biometricEnable: 'Enable BLOU ID',
    biometricDisable: 'Disable BLOU ID',
    biometricReconfigure: 'Reconfigure',
    biometricConfigured: 'BLOU ID CONFIGURED',
    biometricReady: 'Your biometric access is ready.',
    biometricSecureMention: 'Biometrics are securely managed by your device. No facial data is stored on our servers.',
    biometricNativeIntegrationNeeded: 'Current web environment: WebAuthn API / Native biometrics ready for mobile/native integration.',
  },
  live: {
    title: 'BLOU LIVE',
    subtitle: 'Interactive video broadcasts solo or with guests',
    startLive: 'Start a LIVE',
    prepareTitle: 'Prepare a LIVE',
    liveNow: 'Live now',
    discoverCreators: 'Creators to discover',
    popularLives: 'Popular lives',
    upcomingLives: 'Upcoming lives',
    myLives: 'My lives & drafts',
    invitationsTitle: 'Live guest invitations',
    searchPlaceholder: 'Search creators or lives...',
    allCategories: 'All',
    fieldTitle: 'LIVE title',
    fieldDescription: 'Description (optional)',
    fieldCategory: 'Category',
    fieldCover: 'Cover image (optional)',
    fieldVisibility: 'Visibility',
    fieldMode: 'Broadcast mode',
    visibilityPublic: 'Public',
    visibilityPublicDesc: 'Discoverable on BLOU LIVE by all members.',
    visibilityPrivate: 'Private',
    visibilityPrivateDesc: 'Accessible only to invited participants.',
    modeSolo: 'Solo Mode',
    modeSoloDesc: 'Broadcast solo to your audience.',
    modeGuests: 'Guests Mode',
    modeGuestsDesc: 'Invite multiple guests to join the stage.',
    mediaCheckTitle: 'Camera & microphone permissions',
    checkDevices: 'Check camera & mic',
    startMyLive: 'Start my LIVE',
    scheduleLive: 'Schedule LIVE',
    savePreparing: 'Save in preparation',
    follow: 'Follow',
    following: 'Following',
    share: 'Share',
    report: 'Report',
    remindMe: 'Remind me',
    reminded: 'Reminder set',
    viewers: 'viewers',
    viewerSingular: 'viewer',
    followers: 'followers',
    storiesTitle: 'Stories & Live',
    addStory: 'Add Story',
    myStory: 'Your Story',
    whatsNew: "What's New",
    liveChannels: 'Live Channels',
    popularCreators: 'Popular Creators',
    eventsTitle: 'Events & Upcoming Lives',
    cheerLabel: 'Cheer',
    shareWithFriend: 'Share with Friend',
    welcomePrefix: 'Welcome,',
    emptyLiveNow: 'No live broadcast is active right now.',
    emptyPopular: 'No popular lives available yet.',
    emptyUpcoming: 'No upcoming scheduled lives.',
    emptyCreators: 'No creators found for this search.',
    emptyStories: 'Share a photo, video or text story for 24h.',
    categories: {
      education: 'Education',
      technology: 'Technology',
      entrepreneurship: 'Entrepreneurship',
      culture: 'Culture & Arts',
      entertainment: 'Entertainment',
      business: 'Business',
      wellness: 'Wellness',
      gaming: 'Gaming',
      news: 'News',
      general: 'General',
    },
    statuses: {
      PREPARING: 'Preparing',
      SCHEDULED: 'Scheduled',
      LIVE: 'LIVE',
      PAUSED: 'Paused',
      ENDED: 'Ended',
      CANCELLED: 'Cancelled',
    },
  },
  common: {
    loading: 'Loading...',
    error: 'An error occurred.',
    retry: 'Retry',
    cancel: 'Cancel',
    confirm: 'Confirm',
    close: 'Close',
    copy: 'Copy',
    copied: 'Copied',
    add: 'Add',
    sendMessage: 'Send message',
    share: 'Share',
    delete: 'Delete',
    edit: 'Edit',
  },
};

const es: TranslationStrings = {
  ...en,
  slogan: 'Conectar diferente.',
  nav: { home: 'Inicio', chats: 'Chats', circles: 'Circles', live: 'LIVE', profile: 'Perfil' },
  auth: {
    ...en.auth,
    loginTitle: 'Iniciar sesión en BLOU',
    registerTitle: 'Crear cuenta BLOU',
    signIn: 'Entrar',
    createAccount: 'Crear cuenta',
    continueWithGoogle: 'Continuar con Google',
    forgotPassword: '¿Olvidaste tu contraseña?',
  },
  chats: { ...en.chats, title: 'Chats', typeMessage: 'Escribe un mensaje...', send: 'Enviar', typing: 'escribiendo...', online: 'Conectado', offline: 'Sin conexión' },
  circles: {
    ...en.circles,
    title: 'Circles',
    createCircle: 'Crear un Circle',
    searchPlaceholder: 'Buscar un Circle...',
    myCircles: 'Mis Circles',
    discover: 'Descubrir',
    tabs: { publications: 'PUBLICACIONES', files: 'ARCHIVOS', activities: 'ACTIVIDADES', members: 'MIEMBROS' },
  },
  communities: {
    ...en.communities,
    title: 'Comunidades',
    create: 'Crear comunidad',
    categories: {
      education: 'Educación',
      technology: 'Tecnología',
      entrepreneurship: 'Emprendimiento',
      entertainment: 'Entretenimiento',
      business: 'Empresas',
      general: 'Debates generales',
    },
  },
  profile: { ...en.profile, title: 'Perfil', settings: 'Ajustes', privacy: 'Privacidad', language: 'Idioma', country: 'País', logout: 'Cerrar sesión', lightMode: 'Modo claro', darkMode: 'Modo oscuro' },
};

const pt: TranslationStrings = {
  ...en,
  slogan: 'Conectar de outra forma.',
  nav: { home: 'Início', chats: 'Conversas', circles: 'Circles', live: 'LIVE', profile: 'Perfil' },
  auth: {
    ...en.auth,
    loginTitle: 'Entrar no BLOU',
    registerTitle: 'Criar conta BLOU',
    signIn: 'Entrar',
    createAccount: 'Criar conta',
    continueWithGoogle: 'Continuar com Google',
    forgotPassword: 'Esqueceu a senha?',
  },
  chats: { ...en.chats, title: 'Conversas', typeMessage: 'Escreva uma mensagem...', send: 'Enviar', typing: 'digitando...', online: 'Conectado', offline: 'Sem conexão' },
  circles: {
    ...en.circles,
    title: 'Circles',
    createCircle: 'Criar um Circle',
    searchPlaceholder: 'Pesquisar um Circle...',
    myCircles: 'Meus Circles',
    discover: 'Descobrir',
    tabs: { publications: 'PUBLICAÇÕES', files: 'ARQUIVOS', activities: 'ATIVIDADES', members: 'MEMBROS' },
  },
  communities: {
    ...en.communities,
    title: 'Comunidades',
    create: 'Criar comunidade',
    categories: {
      education: 'Educação',
      technology: 'Tecnologia',
      entrepreneurship: 'Empreendedorismo',
      entertainment: 'Entretenimento',
      business: 'Negócios',
      general: 'Discussões gerais',
    },
  },
  profile: { ...en.profile, title: 'Perfil', settings: 'Configurações', privacy: 'Privacidade', language: 'Idioma', country: 'País', logout: 'Sair', lightMode: 'Modo claro', darkMode: 'Modo escuro' },
};

const sw: TranslationStrings = {
  ...en,
  slogan: 'Unganisha kwa njia mpya.',
  nav: { home: 'Mwanzo', chats: 'Mazungumzo', circles: 'Circles', live: 'LIVE', profile: 'Wasifu' },
  auth: {
    ...en.auth,
    loginTitle: 'Ingia kwenye BLOU',
    registerTitle: 'Fungua akaunti ya BLOU',
    signIn: 'Ingia',
    createAccount: 'Fungua akaunti',
    continueWithGoogle: 'Endelea na Google',
    forgotPassword: 'Umesahau nenosiri?',
  },
  chats: { ...en.chats, title: 'Mazungumzo', typeMessage: 'Andika ujumbe...', send: 'Tuma', typing: 'anaandika...', online: 'Imeunganishwa', offline: 'Nje ya mtandao' },
  circles: {
    ...en.circles,
    title: 'Circles',
    createCircle: 'Unda Circle',
    searchPlaceholder: 'Tafuta Circle...',
    myCircles: 'Circles Zangu',
    discover: 'Gundua',
    tabs: { publications: 'MACHAPISHO', files: 'FAILI', activities: 'SHUGHULI', members: 'WANACHAMA' },
  },
  communities: {
    ...en.communities,
    title: 'Jamii',
    create: 'Unda jamii',
    categories: {
      education: 'Elimu',
      technology: 'Teknolojia',
      entrepreneurship: 'Ujasiriamali',
      entertainment: 'Burudani',
      business: 'Biashara',
      general: 'Mazungumzo ya jumla',
    },
  },
  profile: { ...en.profile, title: 'Wasifu', settings: 'Mipangilio', privacy: 'Faragha', language: 'Lugha', country: 'Nchi', logout: 'Ondoka', lightMode: 'Hali ya mwanga', darkMode: 'Hali ya giza' },
};

export const TRANSLATIONS: Record<LanguageCode, TranslationStrings> = { fr, en, es, pt, sw };
