/** French for the load, profile and speed pages (owned by the load group). */
export const frLoad = {
  // ---- Load page
  Current: 'En cours',
  '4 wk': '4 sem.',
  '8 wk': '8 sem.',
  '12 wk': '12 sem.',
  Custom: 'Personnalisé',
  Km: 'Km',
  Hours: 'Heures',
  'd+': 'D+',
  'Training load': 'Charge d’entraînement',
  'Date range': 'Plage de dates',
  Apply: 'Appliquer',
  'Loading saved sessions…': 'Chargement des séances enregistrées…',
  'No activity found': 'Aucune activité trouvée',
  'Zone style': 'Découpage en zones',
  '5 zones': '5 zones',
  '3 zones': '3 zones',
  'Y axis': 'Axe vertical',
  'Day change': 'Variation journalière',
  'Week change': 'Variation hebdomadaire',
  'No heart-rate data in this period, so the zones cannot be split.': 'Aucune donnée de fréquence cardiaque sur cette période\u00a0: impossible de répartir les zones.',
  '{percent}%': '{percent}\u00a0%',
  '±20% of previous day': '±20\u00a0% par rapport au jour précédent',
  '±20% of previous week': '±20\u00a0% par rapport à la semaine précédente',
  Days: 'Jours',
  Weeks: 'Semaines',
  'Period polarization': 'Polarisation sur la période',
  'Time in each zone for {window}': 'Temps passé dans chaque zone\u00a0: {window}',
  'Polarization zones': 'Zones de polarisation',
  'No heart-rate data in this period.': 'Aucune donnée de fréquence cardiaque sur cette période.',
  '{change}% vs previous day': '{change}\u00a0% par rapport au jour précédent',
  '{change}% vs previous week': '{change}\u00a0% par rapport à la semaine précédente',

  // ---- Zone names (lib/load.ts)
  Z1: 'Z1',
  Z2: 'Z2',
  Z3: 'Z3',
  Z4: 'Z4',
  Z5: 'Z5',
  Easy: 'Facile',
  Medium: 'Modérée',
  Hard: 'Intense',

  // ---- Volume chart and chart frame
  '12 mo': '12 mois',
  All: 'Tout',
  Sessions: 'Séances',
  Metric: 'Mesure',
  VOLUME: 'VOLUME',
  Volume: 'Volume',
  From: 'Du',
  To: 'Au',
  'active wk': 'sem. actives',
  'Week of {window} · show full period': 'Semaine du {window} · afficher toute la période',
  session: 'séance',
  sessions: 'séances',
  'Show {label} fullscreen': 'Afficher « {label} » en plein écran',

  // ---- Profile page: tabs and layout
  Physiology: 'Physiologie',
  Speed: 'Vitesse',
  'Show heart-rate time as the main chart': 'Afficher le temps par fréquence cardiaque comme graphique principal',
  'Show pace cost as the main chart': 'Afficher le coût de l’allure comme graphique principal',

  // ---- Pace cost chart
  'What does your pace cost, in beats?': 'Combien coûte votre allure en battements\u00a0?',
  'How pace cost is built': 'Comment est construit le coût de l’allure',
  'Runs only. Each session is stored as at most 360 evenly spaced points. A point stands for the seconds until the next one, so a long run outweighs a short one. A gap over 3 minutes is dropped.':
    'Course à pied uniquement. Chaque séance est conservée sous la forme de 360 points au plus, régulièrement espacés. Un point représente les secondes jusqu’au suivant\u00a0: une sortie longue pèse donc plus qu’une sortie courte. Une coupure de plus de 3 minutes est écartée.',
  'Heart rate outside 40–230 bpm is dropped. A pace slower than 15:00/km or faster than 2:20/km is dropped.':
    'Une fréquence cardiaque hors de 40–230\u00a0bpm est écartée, de même qu’une allure plus lente que 15:00/km ou plus rapide que 2:20/km.',
  'Points fall into 0.25 km/h bins. The line is the time-weighted median. The band is the 25th to 75th percentile of those same weights.':
    'Les points sont regroupés par tranches de 0,25\u00a0km/h. La ligne est la médiane pondérée par le temps. La bande va du 25e au 75e centile, avec les mêmes poids.',
  'One run is scaled until it is at most a quarter of the time in that bin. The sample count stays the raw number of points.':
    'Le poids d’une sortie est réduit jusqu’à ne plus dépasser le quart du temps de la tranche. Le nombre d’échantillons reste le nombre brut de points.',
  'A pace is drawn only when this period has at least 20 samples and both periods have at least 3 different runs. Under 60 seconds the line fades and the band stays off.':
    'Une allure n’est tracée que si la période compte au moins 20 échantillons et si les deux périodes comptent au moins 3 sorties différentes. Sous 60 secondes, la ligne s’estompe et la bande disparaît.',
  'Slower than 8:00/km, and the thin fast tail, stay off unless All speeds is on.':
    'Les allures plus lentes que 8:00/km, ainsi que la fine queue des allures rapides, restent masquées sauf si «\u00a0Toutes les allures\u00a0» est activé.',
  'The beats-per-km/h figure fits bins with at least 60 seconds, weighted by raw time, so a long run can still pull it after the quarter cap.':
    'Le chiffre en battements par km/h s’ajuste sur les tranches d’au moins 60 secondes, pondérées par le temps brut\u00a0: une sortie longue peut donc encore l’influencer malgré le plafond du quart.',
  'Zoom: drag a pace range. On touch, pinch to zoom and double-tap to reset.':
    'Zoom\u00a0: faites glisser sur une plage d’allures. Sur écran tactile, pincez pour zoomer et touchez deux fois pour réinitialiser.',
  'No correction for hills, heat, or fatigue. A session with no FIT file is missing.':
    'Aucune correction pour le dénivelé, la chaleur ou la fatigue. Une séance sans fichier FIT est absente.',
  'same days last year': 'mêmes jours l’an dernier',
  'same days in {year}': 'mêmes jours en {year}',
  'previous year': '12 mois précédents',
  'previous 90 days': '90 jours précédents',
  'Last year · {compare} · {count} · {bands} bands': 'Sur 12 mois · {compare} · {count} · {bands} tranches',
  'Last 90 days · {compare} · {count} · {bands} bands': 'Sur 90 jours · {compare} · {count} · {bands} tranches',
  Period: 'Période',
  '90d': '90 j',
  '1y': '1 an',
  'Compare to': 'Comparer à',
  Previous: 'Précédent',
  'Last year': 'L’année dernière',
  Year: 'Année',
  'Comparison year': 'Année de comparaison',
  'Comparison year {year}': 'Année de comparaison {year}',
  'All speeds': 'Toutes les allures',
  'Reset zoom': 'Réinitialiser le zoom',
  'No speed and heart-rate samples in this period.': 'Aucun échantillon de vitesse et de fréquence cardiaque sur cette période.',
  'No pace has 20 samples and 3 runs on both sides.': 'Aucune allure ne réunit 20 échantillons et 3 sorties de chaque côté.',
  'This year': 'Les 12 derniers mois',
  'This 90 days': 'Les 90 derniers jours',
  '25th–75th': '25e–75e centile',
  'Pace on top · km/h below': 'Allure en haut · km/h en bas',
  'Pace cost chart': 'Graphique du coût de l’allure',
  '{slope} bpm per km/h': '{slope}\u00a0bpm par km/h',
  'At {pace}/km: {bpm} bpm.': 'À {pace}/km\u00a0: {bpm}\u00a0bpm.',
  'At {pace}/km: {bpm} bpm before.': 'À {pace}/km\u00a0: {bpm}\u00a0bpm avant.',
  'At {pace}/km: today {now} bpm · old {before} bpm.': 'À {pace}/km\u00a0: aujourd’hui {now}\u00a0bpm · avant {before}\u00a0bpm.',
  '{now} samples now · {before} before': '{now} échantillons actuellement · {before} avant',

  // ---- Heart-rate time chart
  'Time at each heart rate': 'Temps passé à chaque fréquence cardiaque',
  'How heart-rate time is built': 'Comment est construit le temps par fréquence cardiaque',
  'All runs, not the period on the pace chart. Same 360-point streams. Time is the gap to the next sample. A gap over 3 minutes is dropped.':
    'Toutes les sorties, et non la période du graphique d’allure. Mêmes flux de 360 points. Le temps est l’écart jusqu’à l’échantillon suivant. Une coupure de plus de 3 minutes est écartée.',
  'Both ends of a gap must be 40–230 bpm. Each bin is 2 bpm wide.':
    'Les deux extrémités d’un intervalle doivent se situer entre 40 et 230\u00a0bpm. Chaque tranche fait 2\u00a0bpm de large.',
  'Zones use heart-rate reserve: rest plus your percents of (max − rest). Rest stays at least 30 bpm under max. Three zones fold five: 1–2 easy, 3 medium, 4–5 hard.':
    'Les zones reposent sur la réserve cardiaque\u00a0: FC au repos plus vos pourcentages de (FC max − FC au repos). La FC au repos reste au moins 30\u00a0bpm sous la FC max. Les 3 zones regroupent les 5\u00a0: 1–2 facile, 3 modérée, 4–5 intense.',
  'Zones are a percent of max heart rate. Three zones fold five: 1–2 easy, 3 medium, 4–5 hard.':
    'Les zones sont un pourcentage de la FC max. Les 3 zones regroupent les 5\u00a0: 1–2 facile, 3 modérée, 4–5 intense.',
  'There is no per-run cap and no minimum sample count. A session with no FIT file is missing. The CSV average heart rate is not used.':
    'Pas de plafond par sortie ni de nombre minimal d’échantillons. Une séance sans fichier FIT est absente. La FC moyenne du CSV n’est pas utilisée.',
  'All running history · 2 bpm bins · {basis}': 'Tout l’historique de course · tranches de 2\u00a0bpm · {basis}',
  'Zone grouping': 'Regroupement des zones',
  'No heart-rate samples in running sessions.': 'Aucun échantillon de fréquence cardiaque dans les séances de course.',
  'under {bpm} bpm': 'moins de {bpm}\u00a0bpm',
  '{n}h': '{n}\u00a0h',
  '{n}m': '{n}\u00a0min',
  '{n}s': '{n}\u00a0s',

  // ---- Speed profile
  'Show speed by effort duration as the main chart': 'Afficher la vitesse selon la durée d’effort comme graphique principal',
  'Show record coherence as the main chart': 'Afficher la cohérence des records comme graphique principal',
  'Best efforts are read from run streams only. A session keeps at most 360 points. A gap over 3 minutes breaks the effort, and so does a speed above 47.7 km/h (Usain Bolt’s top speed + 3 km/h); the two sides are never joined. Stops stay in the effort, so their time counts. One unbroken piece can count for 5 km within 100 m, or for 10 km and longer within 200 m, at the pace that piece was actually run. 1 km stays exact. A pace faster than 2:20/km or slower than 15:00/km is dropped. Heart rate outside 40–230 bpm is ignored, and a missing heart rate is not stored as zero.':
    'Les meilleurs efforts sont lus uniquement dans les flux de course à pied. Une séance conserve au plus 360 points. Une coupure de plus de 3 minutes interrompt l’effort, tout comme une vitesse supérieure à 47,7\u00a0km/h (vitesse de pointe d’Usain Bolt + 3\u00a0km/h)\u00a0; les deux côtés ne sont jamais raccordés. Les arrêts restent dans l’effort, leur durée compte. Un tronçon continu peut valoir 5\u00a0km à 100\u00a0m près, ou 10\u00a0km et plus à 200\u00a0m près, à l’allure réellement courue sur ce tronçon. Le 1\u00a0km reste exact. Une allure plus rapide que 2:20/km ou plus lente que 15:00/km est écartée. Une fréquence cardiaque hors de 40–230\u00a0bpm est ignorée, et une FC manquante n’est jamais enregistrée comme zéro.',
  'How coherent are your records': 'Vos records sont-ils cohérents\u00a0?',
  'Critical speed = {pace}/km': 'Vitesse critique\u00a0: {pace}/km',
  'Critical speed not estimated': 'Vitesse critique non estimée',
  'How record coherence is built': 'Comment est construite la cohérence des records',
  'How the chart is built': 'Construction du graphique',
  'How to read it': 'Comment le lire',
  Limits: 'Limites',
  'One of your records anchors the chart; the blue curve is what it implies at every other distance through Riegel’s formula, T₂ = T₁ × (D₂/D₁)^1.06.':
    'Un de vos records sert d’ancrage\u00a0: la courbe bleue montre ce qu’il laisse prévoir à toutes les autres distances avec la formule de Riegel, T₂ = T₁ × (D₂/D₁)^1,06.',
  'The envelope around the curve bounds that prediction between exponents 1.04 (speed profile) and 1.08 (endurance profile).':
    'L’enveloppe autour de la courbe encadre cette prédiction entre les exposants 1,04 (profil vitesse) et 1,08 (profil endurance).',
  'The anchor defaults to 5 km, or to your strongest record at equalised distance when you have no 5 km. You can change it, and the curve follows.':
    'Par défaut, l’ancrage est votre 5\u00a0km, ou à défaut votre meilleur record à distance équivalente. Vous pouvez le changer\u00a0: la courbe suit.',
  'The curve stops at the distances you actually raced: it predicts nothing beyond them.':
    'La courbe s’arrête aux distances que vous avez réellement courues\u00a0: elle ne prédit rien au-delà.',
  'Distances checked: 1 km, 5 km, 10 km, 15 km, 21.1 km, 42.2 km. One you never covered is left off.':
    'Distances examinées\u00a0: 1\u00a0km, 5\u00a0km, 10\u00a0km, 15\u00a0km, 21,1\u00a0km, 42,2\u00a0km. Une distance jamais couverte est omise.',
  'A point on the curve: that record matches the anchor’s level.': 'Un point sur la courbe\u00a0: ce record correspond au niveau de l’ancrage.',
  'A point above: slower than the anchor implied. Below: stronger.': 'Un point au-dessus\u00a0: plus lent que ce que l’ancrage laissait prévoir. En dessous\u00a0: plus fort.',
  'An amber point falls outside the envelope: that is where your records contradict each other most.':
    'Un point ambre sort de l’enveloppe\u00a0: c’est là que vos records se contredisent le plus.',
  'Riegel’s exponent is an empirical constant, not a fit on you. A point outside the envelope does not say a record is wrong: it says this distance and the anchor do not describe the same runner.':
    'L’exposant de Riegel est une constante empirique, pas un ajustement sur vous. Un point hors de l’enveloppe ne signifie pas qu’un record est faux\u00a0: cette distance et l’ancrage ne décrivent simplement pas le même coureur.',
  'Riegel is an empirical rule, roughly valid from 1,500 m to marathon, and assumes training suited to each distance.':
    'La règle de Riegel est empirique, à peu près valable de 1\u00a0500\u00a0m au marathon, et suppose un entraînement adapté à chaque distance.',
  'An old record is still plotted: its gap may describe your past, not your current form.':
    'Un ancien record reste affiché\u00a0: son écart peut refléter votre passé plutôt que votre forme actuelle.',
  'A record set in training and one set in a race are not comparable; the chart does not tell them apart.':
    'Un record réalisé à l’entraînement et un record de course ne sont pas comparables\u00a0; le graphique ne les distingue pas.',
  'Your records placed on the curve one of them implies · {anchor} anchor · {records}':
    'Vos records sur la courbe déduite de l’un d’eux · ancrage {anchor} · {records}',
  '{count} record': '{count} record',
  '{count} records': '{count} records',
  Anchor: 'Ancrage',
  'No distance records yet. A run needs a stream that covers 1 km without a gap over 3 minutes.':
    'Aucun record de distance pour l’instant. Il faut une course dont le flux couvre 1\u00a0km sans coupure de plus de 3 minutes.',
  'Your speed by effort duration': 'Votre vitesse selon la durée de l’effort',
  'How speed by duration is built': 'Comment est construit le graphique vitesse-durée',
  'Each point is a best effort actually run over that duration, computed from your activities. Every published step is shown; the count is never assumed.':
    'Chaque point est un meilleur effort réellement couru sur cette durée, calculé à partir de vos activités. Chaque palier proposé est affiché\u00a0; leur nombre n’est jamais présumé.',
  'Steps: 30 s, 1 min, 2 min, 3 min, 5 min, 10 min, 20 min, 30 min, 45 min, 1 h, 1 h 30, 2 h, 2 h 30.':
    'Paliers\u00a0: 30\u00a0s, 1\u00a0min, 2\u00a0min, 3\u00a0min, 5\u00a0min, 10\u00a0min, 20\u00a0min, 30\u00a0min, 45\u00a0min, 1\u00a0h, 1\u00a0h\u00a030, 2\u00a0h, 2\u00a0h\u00a030.',
  'The duration axis is logarithmic, so 30 s and 2 h 30 keep their real spacing instead of being spread evenly.':
    'L’axe des durées est logarithmique\u00a0: 30\u00a0s et 2\u00a0h\u00a030 gardent leur écart réel au lieu d’être répartis uniformément.',
  'Critical speed is the asymptote of the distance = D′ + critical speed × time fit, on best efforts from 2 min to 20 min, over at least three of those steps and with R² ≥ 0.98.':
    'La vitesse critique est l’asymptote de l’ajustement distance = D′ + vitesse critique × temps, sur les meilleurs efforts de 2 à 20\u00a0min, avec au moins trois de ces paliers et un R² ≥ 0,98.',
  'The solid line joins the observed best efforts; the grey horizontal line is the estimated critical speed, a computed value rather than a measured one.':
    'La ligne pleine relie les meilleurs efforts observés\u00a0; la ligne grise horizontale est la vitesse critique estimée, une valeur calculée et non mesurée.',
  'Point shape carries freshness: filled circle for an effort 90 days old or less, diamond for an older one, square when the date is missing.':
    'La forme du point indique l’ancienneté\u00a0: rond plein pour un effort de 90 jours ou moins, losange pour un effort plus ancien, carré quand la date manque.',
  'A long best effort may sit below the estimated critical speed. The model is calibrated on short efforts and says nothing about that range.':
    'Un long meilleur effort peut se situer sous la vitesse critique estimée. Le modèle est calibré sur des efforts courts et ne dit rien de cette plage.',
  'This is an observational read of your history, not a controlled test nor a physiological threshold measurement.':
    'Il s’agit d’une lecture de votre historique, pas d’un test contrôlé ni d’une mesure de seuil physiologique.',
  'Steps come from different dates, terrains, weather, fatigue states and sensors; none of it is corrected for.':
    'Les paliers proviennent de dates, de terrains, de météos, d’états de fatigue et de capteurs différents\u00a0; rien de tout cela n’est corrigé.',
  'The heart rate shown is the one recorded during that best effort, not your usual heart rate at that pace. A step without heart rate leaves a gap and is never counted as zero.':
    'La FC affichée est celle enregistrée pendant ce meilleur effort, et non votre FC habituelle à cette allure. Un palier sans FC laisse un vide et n’est jamais compté comme zéro.',
  '{count} best effort': '{count} meilleur effort',
  '{count} best efforts': '{count} meilleurs efforts',
  'No timed best efforts yet. A run needs a stream that covers 30 seconds.':
    'Aucun meilleur effort chronométré pour l’instant. Il faut une course dont le flux couvre 30 secondes.',
  'Best efforts': 'Meilleurs efforts',
  '90 days or less': '90 jours ou moins',
  'Older than 90 days': 'Plus de 90 jours',
  'Date missing': 'Date manquante',
  'Estimated critical speed': 'Vitesse critique estimée',
  'Pace · min/km': 'Allure · min/km',
  'The grey line is estimated from efforts between 2 min and 20 min, not a measured effort. A longer effort can sit below it.':
    'La ligne grise est estimée à partir d’efforts de 2 à 20\u00a0min\u00a0; ce n’est pas un effort mesuré. Un effort plus long peut se situer en dessous.',
  'Critical speed stays off until at least three efforts from 2 min to 20 min fit with R² ≥ 0.98.':
    'La vitesse critique reste masquée tant que trois efforts au moins, de 2 à 20\u00a0min, ne s’ajustent pas avec un R² ≥ 0,98.',
  'estimated critical speed': 'vitesse critique estimée',
  'At {distance} the {anchor} implies {pace}/km.': 'À {distance}, le record de {anchor} implique {pace}/km.',
  'Envelope {low}–{high}/km': 'Enveloppe {low}–{high}/km',
  'This record draws the curve.': 'Ce record trace la courbe.',
  'Record {pace}/km · implied {implied}/km.': 'Record {pace}/km · prévu {implied}/km.',
  'Outside the envelope': 'Hors de l’enveloppe',
  'Inside the envelope': 'Dans l’enveloppe',
  'No heart rate': 'Pas de FC',
  today: 'aujourd’hui',
  '1 day ago': 'il y a 1 jour',
  '{days} days ago': 'il y a {days} jours',
  Short: 'Court',
  Intermediate: 'Intermédiaire',
  Long: 'Long',
  'Very long': 'Très long',

  // ---- Swim profile
  'Show SWOLF evolution as the main chart': 'Afficher l’évolution du SWOLF comme graphique principal',
  'Show swim pace cost as the main chart': 'Afficher le coût de l’allure de nage comme graphique principal',
  'What does your swim pace cost, in beats?': 'Combien coûte votre allure de nage en battements\u00a0?',
  'How swim pace cost is built': 'Comment est construit le coût de l’allure de nage',
  'Swims only. Each kept lap is one sample, weighted by its time, so a long interval outweighs a short one.':
    'Natation uniquement. Chaque intervalle conservé est un échantillon, pondéré par sa durée\u00a0: un intervalle long pèse donc plus qu’un intervalle court.',
  'Rests, laps tagged as drills, and pool laps with no stroke count are dropped. A pace faster than 1:10/100 m or slower than 4:00/100 m is dropped, so a 1:00/100 m drill reading never enters a bin. Heart rate outside 40–230 bpm is dropped.':
    'Les repos, les intervalles marqués comme éducatifs, et les intervalles de bassin sans nombre de coups sont écartés. Une allure plus rapide que 1:10/100\u00a0m ou plus lente que 4:00/100\u00a0m est écartée\u00a0: une lecture de 1:00/100\u00a0m pendant des éducatifs n’entre donc jamais dans une tranche. Une fréquence cardiaque hors de 40–230\u00a0bpm est écartée.',
  'Laps fall into 5 s/100 m bins. One swim is scaled until it is at most a quarter of the time in that bin.':
    'Les intervalles sont regroupés par tranches de 5\u00a0s/100\u00a0m. Le poids d’une séance est réduit jusqu’à ne plus dépasser le quart du temps de la tranche.',
  'Inside a bin, a heart rate outside the usual spread (1.5 times the interquartile range) is dropped, then the median and the band are computed again. A fast lap with a normal heart rate stays.':
    'Dans une tranche, une fréquence cardiaque hors de l’écart habituel (1,5 fois l’écart interquartile) est écartée, puis la médiane et la bande sont recalculées. Un intervalle rapide avec une fréquence cardiaque normale reste.',
  'A pace is drawn only when this period has at least 20 laps and both periods have at least 3 different swims. Under 60 seconds the line fades and the band stays off.':
    'Une allure n’est tracée que si la période compte au moins 20 intervalles et si les deux périodes comptent au moins 3 séances différentes. Sous 60 secondes, la ligne s’estompe et la bande disparaît.',
  'Slower than 2:30/100 m, and the thin fast tail, stay off unless All paces is on.':
    'Les allures plus lentes que 2:30/100\u00a0m, ainsi que la fine queue des allures rapides, restent masquées sauf si «\u00a0Toutes les allures\u00a0» est activé.',
  'The beats figure fits bins with at least 60 seconds, weighted by raw time.':
    'Le chiffre en battements s’ajuste sur les tranches d’au moins 60 secondes, pondérées par le temps brut.',
  'No correction for water temperature, walls, or fatigue. A swim with no laps is missing from this chart.':
    'Aucune correction pour la température de l’eau, les murs ou la fatigue. Une nage sans intervalles est absente de ce graphique.',
  'No swim pace and heart-rate laps in this period.': 'Aucun intervalle avec allure et fréquence cardiaque sur cette période.',
  'No pace has 20 laps and 3 swims on both sides.': 'Aucune allure ne réunit 20 intervalles et 3 séances de chaque côté.',
  'All paces': 'Toutes les allures',
  'Pace · /100 m': 'Allure · /100\u00a0m',
  '{slope} bpm per 10 s/100 m': '{slope}\u00a0bpm par 10\u00a0s/100\u00a0m',
  'At {pace}/100 m: {bpm} bpm.': 'À {pace}/100\u00a0m\u00a0: {bpm}\u00a0bpm.',
  'At {pace}/100 m: {bpm} bpm before.': 'À {pace}/100\u00a0m\u00a0: {bpm}\u00a0bpm avant.',
  'At {pace}/100 m: today {now} bpm · old {before} bpm.': 'À {pace}/100\u00a0m\u00a0: aujourd’hui {now}\u00a0bpm · avant {before}\u00a0bpm.',
  'Swim pace cost chart': 'Graphique du coût de l’allure de nage',
  'SWOLF over time': 'Évolution du SWOLF',
  'How SWOLF evolution is built': 'Comment est construite l’évolution du SWOLF',
  'Pool swims only, and only in a 25 m or 50 m pool. The chart opens on the length you swim most.':
    'Nage en bassin uniquement, et seulement en 25\u00a0m ou en 50\u00a0m. Le graphique s’ouvre sur la longueur que vous nagez le plus.',
  'SWOLF is time per length plus strokes per length, weighted by the lengths in the session. Drill laps, rests, laps with no strokes, paces outside 1:10–4:00/100 m, and a SWOLF outside 15–120 are left out.':
    'Le SWOLF est le temps par longueur plus les coups par longueur, pondéré par les longueurs de la séance. Les éducatifs, les repos, les intervalles sans coups, les allures hors de 1:10–4:00/100\u00a0m et un SWOLF hors de 15–120 sont écartés.',
  'When a session has no laps, the watch SWOLF is used if it sits between 15 and 120. A session whose laps are all outliers is left off, even if the watch stored a SWOLF.':
    'Quand une séance n’a pas d’intervalles, le SWOLF de la montre est utilisé s’il se situe entre 15 et 120. Une séance dont tous les intervalles sont des valeurs aberrantes est omise, même si la montre a enregistré un SWOLF.',
  'The line is a 5-session average centered on each swim. A 25 m pool and a 50 m pool are never mixed.':
    'La ligne est une moyenne de 5 séances centrée sur chaque nage. Un bassin de 25\u00a0m et un bassin de 50\u00a0m ne sont jamais mélangés.',
  'No pool swims at this length.': 'Aucune nage en bassin à cette longueur.',
  'Pool length': 'Longueur de bassin',
  SWOLF: 'SWOLF',
  '5-session average': 'Moyenne sur 5 séances',
  'SWOLF chart': 'Graphique du SWOLF',
  'SWOLF {swolf}': 'SWOLF {swolf}',
  '{pace}/100 m': '{pace}/100\u00a0m',
} as const
