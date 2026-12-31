/** French for Drive, Google, Garmin, Strava, profile data and errors (owned by the data group). */
export const frData = {
  // ---- Drive provider: status messages and archive hints
  'the folder of the chosen file': 'Dossier du fichier choisi',
  'The archive is not in Drive, and this device has no activities. Import a Strava or Garmin zip (Import zip), come back here and click Back up archive.':
    'L’archive n’est pas dans Drive, et cet appareil n’a aucune activité. Importez un zip Strava ou Garmin (Importer un zip), puis revenez ici et cliquez sur Sauvegarder l’archive.',
  'The archive is not in Drive yet. Click Back up archive to save it.': 'L’archive n’est pas encore dans Drive. Cliquez sur Sauvegarder l’archive pour l’y enregistrer.',
  '{count} MB': '{count}\u00a0Mo',
  'Google Drive could not be reached.': 'Impossible de joindre Google Drive.',
  'The archive is view only for you, so it was not saved.': 'Vous n’avez qu’un accès en lecture à l’archive, elle n’a donc pas été sauvegardée.',
  'Archive saved ({size}).': 'Archive sauvegardée ({size}).',
  'Archive loaded from Drive.': 'Archive chargée depuis Drive.',
  'Choose the folder for the archive': 'Choisir le dossier de l’archive',
  'Choose the folder for the profile': 'Choisir le dossier du profil',
  'Choose the folder for the profile file': 'Choisir le dossier du fichier de profil',
  'Choose the profile file and the archive': 'Choisir le fichier de profil et l’archive',
  'Saved to the folder "{folder}".': 'Enregistré dans le dossier « {folder} ».',
  'None of the picked files is an AsphaltBurner file. Pick "{profile}" and "{archive}".':
    'Aucun des fichiers choisis n’est un fichier AsphaltBurner. Choisissez « {profile} » et « {archive} ».',
  'Nothing was linked. This device keeps its data.': 'Rien n’a été relié. Cet appareil conserve ses données.',
  'Nothing was loaded. Pick a folder to create the profile file.': 'Rien n’a été chargé. Choisissez un dossier pour y créer le fichier de profil.',
  'Merged with the profile in "{folder}".': 'Fusionné avec le profil du dossier « {folder} ».',
  'Replaced the data of this device with the profile in "{folder}".': 'Données de cet appareil remplacées par le profil du dossier « {folder} ».',
  'You have view access to this file, so it cannot be moved.': 'Vous n’avez qu’un accès en lecture à ce fichier, il ne peut donc pas être déplacé.',
  'Moved to the folder "{folder}".': 'Déplacé dans le dossier « {folder} ».',
  'This device has no activities to back up. Import a Strava or Garmin zip first.': 'Cet appareil n’a aucune activité à sauvegarder. Importez d’abord un zip Strava ou Garmin.',
  'No folder was chosen, so the archive was not saved.': 'Aucun dossier n’a été choisi, l’archive n’a donc pas été sauvegardée.',
  'Data cleared on this device. Drive files were not changed.': 'Données effacées sur cet appareil. Les fichiers Drive n’ont pas été modifiés.',
  'Logged out. Data stays in this browser.': 'Vous êtes déconnecté. Les données restent dans ce navigateur.',

  // ---- Drive files and archives
  'This file is not an AsphaltBurner profile.': 'Ce fichier n’est pas un profil AsphaltBurner.',
  'This file is no longer an AsphaltBurner profile.': 'Ce fichier n’est plus un profil AsphaltBurner.',
  'This file is not an AsphaltBurner archive.': 'Ce fichier n’est pas une archive AsphaltBurner.',
  'This archive comes from a newer version of the app.': 'Cette archive provient d’une version plus récente de l’application.',

  // ---- Google sign-in, picker and Drive API
  'A Google script could not be loaded. Check your connection.': 'Un script Google n’a pas pu être chargé. Vérifiez votre connexion.',
  'Google refused the sign-in. While the app is in testing, the account must be listed as a test user.':
    'Google a refusé la connexion. Tant que l’application est en phase de test, le compte doit figurer parmi les utilisateurs test.',
  'Google sign-in failed ({error}).': 'La connexion à Google a échoué ({error}).',
  'Google Drive is not set up on this build.': 'Google Drive n’est pas configuré dans cette version.',
  'Sign in to Google again.': 'Reconnectez-vous à Google.',
  'Google Picker did not load.': 'Le sélecteur Google n’a pas pu se charger.',
  'My Drive': 'Mon Drive',
  'Shared with me': 'Partagés avec moi',
  '"{name}" is picked. Pick the other file now (profile or archive)?': '« {name} » est sélectionné. Choisir maintenant l’autre fichier (profil ou archive)\u00a0?',
  'Google sign-in expired. Sign in again.': 'La connexion à Google a expiré. Reconnectez-vous.',
  'Google Drive refused this. Check that the file is shared with your account.': 'Google Drive a refusé cette action. Vérifiez que le fichier est partagé avec votre compte.',
  'This file is not available. It may have been removed or not shared with you.': 'Ce fichier n’est pas disponible. Il a peut-être été supprimé ou n’est pas partagé avec vous.',
  'Google Drive answered {status}.': 'Google Drive a répondu {status}.',
  'Google Drive did not open an upload.': 'Google Drive n’a pas ouvert l’envoi.',

  // ---- Garmin
  'Connector backend is not running. Start it with docker compose up backend. Zip import still works.':
    'Le backend des connecteurs ne répond pas. Lancez-le avec docker compose up backend. L’import du zip reste disponible.',
  'Could not reach Garmin. Sync stopped; try Sync again.':
    'Impossible de joindre Garmin. Synchronisation arrêtée\u00a0; réessayez Synchroniser.',
  'Could not reach COROS. Sync stopped; try Sync again.':
    'Impossible de joindre COROS. Synchronisation arrêtée\u00a0; réessayez Synchroniser.',
  'Garmin rejected this key. Create a new one on Garmin Connect.': 'Garmin a refusé cette clé. Créez-en une nouvelle sur Garmin Connect.',
  'Garmin answered {status} to the token request.': 'Garmin a répondu {status} à la demande de jeton.',
  '{service} no longer accepts this login. The athlete must reconnect it.': '{service} n’accepte plus cette connexion. L’athlète doit la rétablir.',
  'COROS limit reached. What was saved is kept; sync again later.':
    'Limite COROS atteinte. Ce qui a été enregistré est conservé\u00a0: synchronisez à nouveau plus tard.',
  'Garmin sent no access token.': 'Garmin n’a envoyé aucun jeton d’accès.',
  'Garmin session expired. Sync again to refresh it.': 'La session Garmin a expiré. Synchronisez à nouveau pour la renouveler.',
  'Garmin rate limit reached. What was saved is kept; sync again later.': 'Limite de requêtes Garmin atteinte. Ce qui a été enregistré est conservé\u00a0: synchronisez à nouveau plus tard.',
  'Garmin answered {status}. Sync stopped; what was saved is kept.': 'Garmin a répondu {status}. La synchronisation s’est arrêtée\u00a0; ce qui a été enregistré est conservé.',
  Session: 'Séance',
  'This Garmin export has no activities (summarizedActivities.json).': 'Cet export Garmin ne contient aucune activité (summarizedActivities.json).',
  'Reading Garmin files': 'Lecture des fichiers Garmin',

  // ---- Strava
  'gzip is not supported in this browser': 'Ce navigateur ne prend pas en charge gzip.',
  'This zip has no activities.csv. Use the export from Strava → Settings → My Account.':
    'Ce zip ne contient pas de fichier activities.csv. Utilisez l’export de Strava (Paramètres → Mon compte).',
  'activities.csv has no dated sessions.': 'Le fichier activities.csv ne contient aucune séance datée.',
} as const
