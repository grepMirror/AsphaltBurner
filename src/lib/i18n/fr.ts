/**
 * French. Keys are the English text (see index.ts). Written as French people write it, not word for word:
 * "vous" form, « » quotes, a no-break space before : ; ? ! and units, and the running vocabulary of the app
 * (allure, FC max, FC repos, zone, séance, sortie, EF, Assimilation...).
 * Every key used with t() must exist here: tsc fails on a missing one.
 */
export const frShell = {
  // ---- Navigation and header
  Calendar: 'Calendrier',
  Load: 'Charge',
  Planner: 'Planificateur',
  Profile: 'Profil',
  'Profile: {name}': 'Profil\u00a0: {name}',
  Activities: 'Activités',
  'Reading {done}/{total}': 'Lecture {done}/{total}',
  Close: 'Fermer',
  Done: 'Terminé',
  Cancel: 'Annuler',
  Name: 'Nom',
  Language: 'Langue',
  'Heart rate': 'Fréquence cardiaque',
  Connectors: 'Connecteurs',

  // ---- Sync badge
  'Saving…': 'Sauvegarde…',
  Saved: 'Sauvegardé',
  'Not saved': 'Non sauvegardé',
  'Synced to your account': 'Synchronisé avec votre compte',
  'Syncing to your account': 'Synchronisation avec votre compte',
  'Not synced. Tap to sync now': 'Non synchronisé. Touchez pour synchroniser',
  'Saved in Google Drive': 'Sauvegardé dans Google Drive',
  'Saving to Google Drive': 'Sauvegarde dans Google Drive',
  'Not saved. Open the Google Drive connector': 'Non sauvegardé. Ouvrir le connecteur Google Drive',

  // ---- Sign-in page
  Account: 'Compte',
  'Create account': 'Créer un compte',
  'Invite code': 'Code d’invitation',
  Username: 'Identifiant',
  Password: 'Mot de passe',
  'Ask a friend already on AsphaltBurner for a code': 'Demandez un code à un ami déjà inscrit sur AsphaltBurner',
  'Show password': 'Afficher le mot de passe',
  'Hide password': 'Masquer le mot de passe',
  'Signing in…': 'Connexion…',
  'Creating account…': 'Création du compte…',
  'Checking the server…': 'Vérification du serveur…',
  'The server is unreachable. Check your connection, then try again.': 'Le serveur est injoignable. Vérifiez votre connexion, puis réessayez.',
  Retry: 'Réessayer',
  'Wrong username or password.': 'Identifiant ou mot de passe incorrect.',
  'This invite code does not exist.': 'Ce code d’invitation n’existe pas.',
  'This invite code was already used.': 'Ce code d’invitation a déjà été utilisé.',
  'This username is already taken.': 'Cet identifiant est déjà pris.',
  'Use 3 to 32 letters, digits, dots, dashes or underscores.': 'Utilisez 3 à 32 lettres, chiffres, points, tirets ou tirets bas.',
  'The password needs at least 8 characters.': 'Le mot de passe doit contenir au moins 8 caractères.',
  'Something went wrong. Try again.': 'Une erreur est survenue. Réessayez.',
  'Could not reach the server. Check your connection and try again.': 'Impossible de joindre le serveur. Vérifiez la connexion et réessayez.',
  'Your session has expired. Sign in again.': 'Votre session a expiré. Reconnectez-vous.',
  'Pause animation': 'Mettre l’animation en pause',
  'Play animation': 'Reprendre l’animation',

  // ---- Welcome after sign-up
  'Welcome to AsphaltBurner': 'Bienvenue sur AsphaltBurner',
  'Your account is ready. Bring your past activities with you: request your archive from Strava or Garmin, then drop the .zip file in the Activities section.':
    'Votre compte est prêt. Importez vos activités passées : demandez votre archive à Strava ou Garmin, puis déposez le fichier .zip dans la section Activités.',
  'Request your Strava archive': 'Demander mon archive Strava',
  'Request your Garmin export': 'Demander mon export Garmin',
  'The archive arrives by email. Then drop the .zip here.': 'L’archive arrive par e-mail. Déposez ensuite le .zip ici.',
  'Got it': 'Compris',
  'Invite a friend': 'Inviter un ami',
  'Coaching {name}': 'Vous coachez {name}',
  Exit: 'Sortir',
  'Not available while acting as an athlete.': 'Indisponible pendant que vous coachez un athlète.',
  Sharing: 'Partage',
  'Give access': 'Donner accès',
  Revoke: 'Retirer',
  Leave: 'Quitter',
  'Can act on your account': 'Peut agir sur votre compte',
  'Accounts you can coach': 'Comptes que vous coachez',
  'Nobody has access to your account yet.': 'Personne n’a encore accès à votre compte.',
  'No account is shared with you yet.': 'Aucun compte ne vous est partagé pour l’instant.',
  'Sharing is not available right now.': 'Partage indisponible pour le moment.',
  'Update your account password': 'Modifier le mot de passe de votre compte',
  'Change password': 'Modifier',
  'Current password': 'Mot de passe actuel',
  'New password': 'Nouveau mot de passe',
  'Confirm new password': 'Confirmer le nouveau mot de passe',
  'At least 8 characters.': 'Au moins 8 caractères.',
  'Passwords do not match.': 'Les mots de passe ne correspondent pas.',
  'Show passwords': 'Afficher les mots de passe',
  'Update password': 'Mettre à jour',
  'Updating…': 'Mise à jour…',
  'Password updated.': 'Mot de passe mis à jour.',
  'Current password is incorrect.': 'Le mot de passe actuel est incorrect.',
  'Too many attempts. Try again later.': 'Trop de tentatives. Réessayez plus tard.',

  'Account created': 'Compte créé',
  'Signed in': 'Connecté',
  'Sync failed': 'Échec de la synchronisation',
  'Could not reach the server. Check your connection and try Sync again.':
    'Impossible de joindre le serveur. Vérifiez la connexion et relancez la synchronisation.',
  'Register failed': 'Échec de l’inscription',
  'Login failed': 'Échec de la connexion',
  'Import failed': 'Échec de l’import',
  'Synced · pulled {pulled}, pushed {pushed}': 'Synchronisé · reçu {pulled}, envoyé {pushed}',
  'Imported {count} activities to the server': '{count} activités importées sur le serveur',
  'Upload the archive to your account?': 'Envoyer l’archive sur votre compte\u00a0?',
  'The activities are only in this browser. Uploading them to the server keeps them safe and lets another device load them.':
    'Les activités ne sont que dans ce navigateur. Les envoyer sur le serveur les protège et permet à un autre appareil de les charger.',
  'Yes, upload to the server': 'Oui, envoyer sur le serveur',
  'The archive is only in this browser for now.': 'L’archive n’est que dans ce navigateur pour l’instant.',
  'This deletes the {count} activities saved on this device for this profile. Server data is not deleted.':
    'Cela supprime les {count} activités enregistrées sur cet appareil pour ce profil. Les données du serveur ne sont pas effacées.',
  'Erase all your data?': 'Effacer toutes vos données\u00a0?',
  'This erases everything saved for this profile, on this device and on the server: the {count} activities, plans, planned sessions, week blocks, heart-rate settings, and the Garmin and COROS logins. This cannot be undone.':
    'Cela efface tout ce qui est enregistré pour ce profil, sur cet appareil et sur le serveur\u00a0: les {count} activités, les plans, les séances planifiées, les blocs de semaine, les réglages de fréquence cardiaque, et les connexions Garmin et COROS. Action irréversible.',
  'Erase everything': 'Tout effacer',
  'Erasing…': 'Effacement…',
  'Upload to server': 'Envoyer sur le serveur',
  'Uploading…': 'Envoi…',
  'Your history is only on this device. Upload it to keep it safe and to use it on another device.':
    'Votre historique n’est que sur cet appareil. Envoyez-le pour le protéger et le retrouver sur un autre appareil.',
  'Replace history data': 'Remplacer l’historique',
  'Replace your history?': 'Remplacer votre historique\u00a0?',
  'Your previous history ({count} activities from archives) will be erased from this device and from the server, then replaced by this archive. Live Garmin and COROS activities are kept. This cannot be undone.':
    'Votre historique actuel ({count} activités issues d’archives) sera effacé de cet appareil et du serveur, puis remplacé par cette archive. Les activités synchronisées en direct par Garmin et COROS sont conservées. Action irréversible.',
  'Yes, replace my history': 'Oui, remplacer mon historique',
  'Replacing…': 'Remplacement…',
  'Loading your data': 'Chargement de vos données',
  'Your profile and activities are being loaded from your account. This only happens once on a new device.':
    'Votre profil et vos activités sont chargés depuis votre compte. Cela n’arrive qu’une fois sur un nouvel appareil.',
  '{done} / {total} activities': '{done} / {total} activités',

  // ---- Drive card and connectors
  'Not synced': 'Non synchronisé',
  'Syncing…': 'Synchronisation…',
  Synced: 'Synchronisé',
  'View only': 'Lecture seule',
  Problem: 'Problème',
  'Not connected': 'Non connecté',
  Connected: 'Connecté',
  'Reconnect needed': 'À reconnecter',
  Reconnect: 'Reconnecter',
  '{service}: your login no longer works. Reconnect it to keep receiving your workouts.':
    '{service}\u00a0: votre connexion ne fonctionne plus. Reconnectez-la pour continuer à recevoir vos séances.',
  '{service}: the login of {name} no longer works. New workouts will arrive once {name} reconnects it.':
    '{service}\u00a0: la connexion de {name} ne fonctionne plus. Les nouvelles séances arriveront quand {name} l’aura rétablie.',
  'Not set up on this build. It needs VITE_GOOGLE_CLIENT_ID, VITE_GOOGLE_API_KEY and VITE_GOOGLE_APP_ID.':
    'Non configuré dans cette version. Il faut VITE_GOOGLE_CLIENT_ID, VITE_GOOGLE_API_KEY et VITE_GOOGLE_APP_ID.',
  'Sign in': 'Se connecter',
  'Folder: {name}': 'Dossier\u00a0: {name}',
  'not shown': 'non affiché',
  'Last sync: {when}': 'Dernière synchro\u00a0: {when}',
  never: 'jamais',
  'Archive: backed up in Drive': 'Archive\u00a0: sauvegardée dans Drive',
  'Archive: not backed up': 'Archive\u00a0: non sauvegardée',
  'You have view access to this file. Your changes stay on this device.':
    'Vous n’avez qu’un accès en lecture à ce fichier. Vos modifications restent sur cet appareil.',
  'To load existing data, choose both your profile file and your archive in the Drive chooser.':
    'Pour charger des données existantes, sélectionnez à la fois le fichier de profil et l’archive dans le sélecteur Drive.',
  'Sync now': 'Synchroniser',
  'Change Drive folder': 'Changer de dossier Drive',
  'Choose Drive files': 'Choisir les fichiers Drive',
  'Save in a folder': 'Enregistrer dans un dossier',
  'Back up archive': 'Sauvegarder l’archive',
  'Log out': 'Se déconnecter',
  'Logging out…': 'Déconnexion…',
  'Saving your data before logging out…': 'Sauvegarde de vos données avant la déconnexion…',
  'Could not save your data to the server': 'Impossible de sauvegarder vos données sur le serveur',
  'Log out and delete local data anyway?': 'Se déconnecter et effacer quand même les données locales\u00a0?',
  'What is not on the server yet is lost. Cancel keeps you signed in with your data on this device.':
    'Ce qui n’est pas encore sur le serveur sera perdu. Annuler vous garde connecté avec vos données sur cet appareil.',
  'Log out and delete local data': 'Se déconnecter et effacer les données locales',
  'A sync is still running. Try again in a moment.': 'Une synchronisation est en cours. Réessayez dans un instant.',
  'You are not signed in.': 'Vous n’êtes pas connecté.',
  '{count} activities are not on the server yet.': '{count} activités ne sont pas encore sur le serveur.',
  'Garmin could not be reached.': 'Impossible de joindre Garmin.',
  'Full history loaded.': 'Historique complet chargé.',
  'Loaded back to {day}. Sync again to continue older history.': 'Chargé jusqu’au {day}. Synchronisez à nouveau pour récupérer l’historique plus ancien.',
  'Live sync checked back to {day}. Days already in your zip are skipped; sync again for older history.':
    'Sync live vérifiée jusqu’au {day}. Les jours déjà dans votre zip sont ignorés\u00a0; synchronisez à nouveau pour l’historique plus ancien.',
  'Up to date. New Garmin activities since your archive will sync here.':
    'À jour. Les nouvelles activités Garmin depuis votre archive seront synchronisées ici.',
  'No history loaded yet.': 'Aucun historique chargé pour l’instant.',
  'Your own activities through the': 'Vos activités via',
  'Garmin Personal API': 'l’API personnelle Garmin',
  '. Days already covered by your zip are kept as they are.':
    '. Les jours déjà couverts par votre zip sont conservés tels quels.',
  'Invite code ready': 'Code d’invitation prêt',
  'Share this code with a friend so they can create an account. It works once.':
    'Partagez ce code avec un ami pour qu’il crée un compte. Il ne sert qu’une fois.',
  'Copy code': 'Copier le code',
  Copied: 'Copié',
  'Could not create invite': 'Impossible de créer l’invitation',
  'Another profile is syncing': 'Un autre profil est en cours de synchronisation',
  Disconnect: 'Déconnecter',
  'Garmin Personal API key': 'Clé d’API personnelle Garmin',
  'Personal API key': 'Clé d’API personnelle',
  'Connecting…': 'Connexion…',
  Connect: 'Connecter',
  COROS: 'COROS',
  'mixed sources': 'sources mixtes',
  'COROS could not be reached.': 'Impossible de joindre COROS.',
  'Your own activities through the official COROS MCP. Sign in with COROS; no password is stored here.':
    'Vos activités via le MCP officiel COROS. Connectez-vous avec COROS\u00a0; aucun mot de passe n’est stocké ici.',
  'Opening COROS…': 'Ouverture de COROS…',
  'Connect with COROS': 'Connecter avec COROS',
  'Finishing COROS login…': 'Finalisation de la connexion COROS…',
  'COROS login failed.': 'La connexion COROS a échoué.',
  'Login kept for profile "{name}".': 'Connexion liée au profil « {name} ».',
  'Saved with your account when you are signed in.': 'Enregistrée sur votre compte quand vous êtes connecté.',
  'Could not save Garmin login to your account.': 'Impossible d’enregistrer la connexion Garmin sur votre compte.',
  'Could not save COROS login to your account.': 'Impossible d’enregistrer la connexion COROS sur votre compte.',

  // ---- Drive welcome and prompt
  'Sign in to Google Drive': 'Connexion à Google Drive',
  'This profile is linked to Google Drive, but the sign-in has ended. Sign in to resume syncing it. The data on this device is unchanged.':
    'Ce profil est relié à Google Drive, mais la connexion a expiré. Connectez-vous pour reprendre la synchronisation. Les données de cet appareil ne changent pas.',
  'Not now': 'Pas maintenant',
  'Not saved in Drive': 'Non sauvegardé dans Drive',
  'Your data is not saved except in this browser. The "Not saved" badge in the header stays as a reminder until you connect Google Drive.':
    'Vos données ne sont sauvegardées que dans ce navigateur. Le badge « Non sauvegardé » de l’en-tête reste affiché jusqu’à ce que vous connectiez Google Drive.',
  'Save this profile to Google Drive, or load one that is already there.': 'Sauvegardez ce profil dans Google Drive, ou chargez celui qui s’y trouve déjà.',
  'Save to Drive': 'Sauvegarder dans Drive',
  'Load from Drive': 'Charger depuis Drive',
  'In the Drive chooser, select both your profile file ("{profile}") and your archive ("{archive}"). Files shared with you are under "Shared with me".':
    'Dans le sélecteur Drive, choisissez à la fois votre fichier de profil (« {profile} ») et votre archive (« {archive} »). Les fichiers partagés avec vous sont dans « Partagés avec moi ».',
  'Save to or load from Google Drive? Connect the Google account that holds your data.':
    'Sauvegarder dans Google Drive ou charger depuis Drive\u00a0? Connectez le compte Google qui contient vos données.',
  'Connect Google Drive': 'Connecter Google Drive',
  '{count} session': '{count} séance',
  '{count} sessions': '{count} séances',
  '{count} plan': '{count} plan',
  '{count} plans': '{count} plans',
  '{count} planned session': '{count} séance planifiée',
  '{count} planned sessions': '{count} séances planifiées',
  Strava: 'Strava',
  Garmin: 'Garmin',
  'Strava and Garmin': 'Strava et Garmin',
  '{source} activities: {count}': 'Activités {source}\u00a0: {count}',
  ', from {from} to {to}': ', du {from} au {to}',
  ' from "{folder}"': ' depuis « {folder} »',
  ' from Drive': ' depuis Drive',
  '"{name}" was loaded{where} together with its activity archive.': '« {name} » a été chargé{where}, avec son archive d’activités.',
  'Profile loaded with its archive': 'Profil chargé avec son archive',
  'Profile loaded without an archive': 'Profil chargé sans archive',
  '"{name}" was loaded{where}, but no archive was found next to it, so no activities came with it. To add them, import your Strava or Garmin zip on this device (Import zip), then come back to the Google Drive card and click Back up archive.':
    '« {name} » a été chargé{where}, mais aucune archive n’a été trouvée à côté, donc aucune activité n’est arrivée avec lui. Pour les ajouter, importez votre zip Strava ou Garmin sur cet appareil (Importer un zip), puis revenez à la carte Google Drive et cliquez sur Sauvegarder l’archive.',
  'Profile without an archive': 'Profil sans archive',
  'You picked only the profile file "{name}". This loads your profile history: {sessions}, {plans}, week blocks and heart-rate settings. No activities come with it.':
    'Vous n’avez choisi que le fichier de profil « {name} ». Il charge votre historique\u00a0: {sessions}, {plans}, les blocs de semaine et les réglages de fréquence cardiaque. Aucune activité n’y est associée.',
  'Load the profile': 'Charger le profil',
  'Links the profile file and loads its plans, sessions, week blocks and settings. The activities on this device are kept, and the archive is created in Drive by the first backup.':
    'Relie le fichier de profil et charge ses plans, séances, blocs de semaine et réglages. Les activités de cet appareil sont conservées, et l’archive est créée dans Drive lors de la première sauvegarde.',
  'Choose both files': 'Choisir les deux fichiers',
  'Opens the Drive chooser again, to pick the profile file and the archive together.':
    'Rouvre le sélecteur Drive pour choisir ensemble le fichier de profil et l’archive.',
  'Nothing is linked and nothing changes.': 'Rien n’est relié et rien ne change.',
  'Archive without a profile': 'Archive sans profil',
  'You picked only the archive. {summary}. An archive holds activities only: no profile, plans or settings.':
    'Vous n’avez choisi que l’archive. {summary}. Une archive ne contient que des activités\u00a0: ni profil, ni plans, ni réglages.',
  'You picked only the archive. {summary}. An archive holds activities only: no profile, plans or settings. This device already has a profile, so pick its profile file together with the archive.':
    'Vous n’avez choisi que l’archive. {summary}. Une archive ne contient que des activités\u00a0: ni profil, ni plans, ni réglages. Cet appareil a déjà un profil\u00a0: choisissez son fichier de profil en même temps que l’archive.',
  'Load the history and create the profile file': 'Charger l’historique et créer le fichier de profil',
  'Loads the activities, then asks for a folder and creates a new profile file there, with the settings of this device, linked to this archive.':
    'Charge les activités, puis demande un dossier et y crée un fichier de profil avec les réglages de cet appareil, relié à cette archive.',
  'Another profile is in this folder': 'Un autre profil se trouve dans ce dossier',
  '"{folder}" holds the profile "{remote}", not "{local}". Do you want to load it?':
    'Le dossier « {folder} » contient le profil « {remote} », et non « {local} ». Voulez-vous le charger\u00a0?',
  'Load "{name}"': 'Charger « {name} »',
  'Replaces everything on this device with "{name}" and its archive: sessions, plans, week blocks, heart-rate settings and activities. This cannot be undone.':
    'Remplace tout sur cet appareil par « {name} » et son archive\u00a0: séances, plans, blocs de semaine, réglages de fréquence cardiaque et activités. Action irréversible.',
  'Replaces the sessions, plans, week blocks and heart-rate settings of this device with those of "{name}". The folder has no archive, so the activities on this device are kept. This cannot be undone.':
    'Remplace les séances, plans, blocs de semaine et réglages de fréquence cardiaque de cet appareil par ceux de « {name} ». Le dossier n’a pas d’archive, donc les activités de cet appareil sont conservées. Action irréversible.',
  'This folder has no profile yet': 'Ce dossier ne contient pas encore de profil',
  '"{folder}" holds no profile file, so "{local}" is not in Drive yet. What do you want to do?':
    'Le dossier « {folder} » ne contient aucun fichier de profil, donc « {local} » n’est pas encore dans Drive. Que voulez-vous faire\u00a0?',
  'Sync "{name}" to Drive': 'Synchroniser « {name} » avec Drive',
  'Saves this profile in the folder, with its archive if this device has one. Nothing else in the folder is changed.':
    'Enregistre ce profil dans le dossier, avec son archive si cet appareil en a une. Rien d’autre dans le dossier n’est modifié.',
  'Start over with an empty profile': 'Repartir d’un profil vide',
  'Erases everything on this device: "{name}" with its sessions, plans, week blocks and heart-rate settings, the activities and the Garmin connection. An empty profile is then saved in the folder, ready for you to create plans or import a zip. This cannot be undone.':
    'Efface tout sur cet appareil\u00a0: « {name} » avec ses séances, plans, blocs de semaine et réglages de fréquence cardiaque, ses activités et la connexion Garmin. Un profil vide est ensuite enregistré dans le dossier, prêt pour créer des plans ou importer un zip. Action irréversible.',
  'Nothing changes.': 'Rien ne change.',
  'Empty profile saved': 'Profil vide enregistré',
  'An empty profile was saved in "{folder}". Open your profile (top right) and drop your Strava or Garmin archive in the Activities zone to see your whole history. You can also change the profile name there.':
    'Un profil vide a été enregistré dans « {folder} ». Ouvrez votre profil (en haut à droite) et déposez votre archive Strava ou Garmin dans la zone Activités pour voir tout votre historique. Vous pouvez aussi changer le nom du profil à cet endroit.',
  'This folder already has your profile': 'Ce dossier contient déjà votre profil',
  '"{folder}" holds a profile file for this profile, and this device has planner data too. This device: {localSessions}, {localPlans}. In Drive: {remoteSessions}, {remotePlans}.':
    'Le dossier « {folder} » contient un fichier de profil pour ce profil, et cet appareil a aussi des données de planification. Sur cet appareil\u00a0: {localSessions}, {localPlans}. Dans Drive\u00a0: {remoteSessions}, {remotePlans}.',
  Merge: 'Fusionner',
  'Keeps the sessions, plans and week blocks of both. When the same item is in both, the copy edited most recently wins. The merged result is saved to the file in Drive.':
    'Garde les séances, plans et blocs de semaine des deux. Quand un même élément figure dans les deux, la version modifiée en dernier l’emporte. Le résultat fusionné est enregistré dans le fichier Drive.',
  "Replace this device's data": 'Remplacer les données de cet appareil',
  "Deletes this device's sessions, plans and week blocks and loads those of the Drive file instead. Heart-rate settings come from the file too. This cannot be undone.":
    'Supprime les séances, plans et blocs de semaine de cet appareil, et charge à la place ceux du fichier Drive. Les réglages de fréquence cardiaque viennent aussi du fichier. Action irréversible.',

  // ---- Import and activities zone
  'Log in first in the Google Drive connector below. Until then the archive stays only in this browser.':
    'Connectez-vous d’abord dans le connecteur Google Drive ci-dessous. D’ici là, l’archive ne reste que dans ce navigateur.',
  'Drop a Strava or Garmin export .zip here': 'Déposez ici un zip d’export Strava ou Garmin',
  'Importing…': 'Import en cours…',
  'or choose the file': 'ou choisissez le fichier',
  '{count} activities, {source}, {from} to {to}': '{count} activités, {source}, du {from} au {to}',
  'Clear data': 'Effacer les données',
  'Save the archive in Google Drive?': 'Sauvegarder l’archive dans Google Drive\u00a0?',
  'The activities are only in this browser. An archive copy in Google Drive keeps them safe and lets another device load them.':
    'Les activités ne sont que dans ce navigateur. Une copie de l’archive dans Google Drive les garde en sécurité et permet à un autre appareil de les charger.',
  'Yes, save it to Google Drive': 'Oui, la sauvegarder dans Google Drive',
  'No, keep it in this browser': 'Non, la garder dans ce navigateur',
  'Kept in this browser': 'Conservé dans ce navigateur',
  'The archive is only in this browser. It is not saved in Google Drive until you back it up from the Google Drive connector.':
    'L’archive n’est que dans ce navigateur. Elle n’est pas sauvegardée dans Google Drive tant que vous ne la sauvegardez pas depuis le connecteur Google Drive.',
  'Clear data on this device?': 'Effacer les données de cet appareil\u00a0?',
  'This deletes everything saved on this device for this profile: the {count} activities, plans, planned sessions, week blocks, name, heart-rate settings, the Garmin login and the Google Drive link. The Google account stays signed in.':
    'Cela supprime tout ce qui est enregistré sur cet appareil pour ce profil\u00a0: les {count} activités, les plans, les séances planifiées, les blocs de semaine, le nom, les réglages de fréquence cardiaque, la connexion Garmin et le lien Google Drive. Le compte Google reste connecté.',
  'Files in Google Drive are not deleted. Remove them by hand in Google Drive if you want them gone.':
    'Les fichiers de Google Drive ne sont pas supprimés. Supprimez-les vous-même dans Google Drive si vous voulez vous en débarrasser.',

  // ---- Heart rate
  'Intensity zones :': 'Zones d’intensité\u00a0:',
  Intensity: 'Intensité',
  'Max heart rate': 'FC max',
  'Resting heart rate': 'FC au repos',
  'Rest HR': 'FC repos',
  'Zone {n} upper percent': 'Zone {n}, limite haute en %',
  'Karvonen method': 'Méthode de Karvonen',
  'Target HR = resting HR + % × (max HR − resting HR)': 'FC cible = FC repos + % × (FC max − FC repos)',
  'Zones are personal. Two runners with the same max but different resting rates (45 versus 70) do not share the same zones. Percent of max would give them the same thresholds.':
    'Les zones sont personnelles. Deux coureurs avec la même FC max mais des FC repos différentes (45 et 70) n’ont pas les mêmes zones. Un pourcentage de la FC max leur donnerait les mêmes seuils.',
  'It tracks real effort more closely. A percent of heart-rate reserve is close to a percent of VO2 reserve.':
    'Elle suit mieux l’effort réel\u00a0: un pourcentage de la réserve cardiaque est proche d’un pourcentage de la réserve en VO2.',
  'Resting heart rate changes over time, so comparing a long period is unreliable.':
    'La FC au repos évolue avec le temps\u00a0: comparer une longue période n’est donc pas fiable.',

  // ---- Swim copy menu
  'Copy by interval / lap': 'Copier par intervalle / tour',
  'Copy by {length} length': 'Copier par longueur ({length})',
  'Load {length} lengths from Garmin': 'Charger les longueurs ({length}) depuis Garmin',
  'Re-import the FIT file to get per-length splits.': 'Réimportez le fichier FIT pour obtenir les temps par longueur.',
  'No per-length data in this FIT file.': 'Aucune donnée par longueur dans ce fichier FIT.',

  // ---- AI assistant (MCP) connector
  'AI assistant (MCP)': 'Assistant IA (MCP)',
  'Let an AI assistant read your training and discuss it with you. It can only read: it cannot change anything.':
    'Laissez un assistant IA lire votre entraînement pour en discuter avec vous. Il peut seulement lire : il ne modifie rien.',
  'Server address': 'Adresse du serveur',
  'In the assistant, add a custom connector with this address and a Bearer token. Tokens expire after {days} days.':
    'Dans l’assistant, ajoutez un connecteur personnalisé avec cette adresse et un jeton Bearer. Les jetons expirent après {days} jours.',
  'Connection name': 'Nom de la connexion',
  'Create token': 'Créer un jeton',
  'Creating…': 'Création…',
  'Could not create the connection.': 'Impossible de créer la connexion.',
  'Could not load connections.': 'Impossible de charger les connexions.',
  'Could not revoke the connection.': 'Impossible de révoquer la connexion.',
  'Your new token': 'Votre nouveau jeton',
  'Copy this token now. It will not be shown again.': 'Copiez ce jeton maintenant. Il ne sera plus affiché.',
  'Copy token': 'Copier le jeton',
  'Active connections': 'Connexions actives',
  'No connection yet.': 'Aucune connexion pour l’instant.',
  'Never used': 'Jamais utilisée',
  'Last used {when}': 'Dernière utilisation {when}',
  Expired: 'Expiré',
  'Expires {when}': 'Expire le {when}',

  // @@ more
} as const
