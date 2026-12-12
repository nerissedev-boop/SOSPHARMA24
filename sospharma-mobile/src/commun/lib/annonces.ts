import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

import { distanceKm, environ } from './format';
import { positionApproximative } from './geo';
import { t } from './i18n';
import { useEnLigne } from './reseau';

type Options = {
  /**
   * Annoncé aussi sur Android : message écrit nulle part à l'écran (résultat d'un filtre), ou
   * affiché dans une vue qui vient d'apparaître (TalkBack ne lit une région « live » que quand
   * elle change, pas quand elle naît).
   */
  horsEcran?: boolean;
};

/** Même message dans ce délai : lu une seule fois (deux écrans montés qui annoncent la même chose). */
const DOUBLON_MS = 2000;
let derniere = { message: '', instant: 0 };

/**
 * Fait lire un message par le lecteur d'écran, sans déplacer le focus.
 * iOS n'a pas de région « live » : VoiceOver ne lit que ce qu'on lui annonce. Sur Android, le texte
 * affiché porte `accessibilityLiveRegion` et TalkBack le lit à son apparition : l'annoncer en plus
 * le ferait lire deux fois. La file d'attente d'iOS évite de couper ce que VoiceOver est en train de dire.
 */
export function annoncer(message: string, { horsEcran = false }: Options = {}): void {
  if (!message) return;
  const maintenant = Date.now();
  if (message === derniere.message && maintenant - derniere.instant < DOUBLON_MS) return;
  derniere = { message, instant: maintenant };
  if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
  else if (Platform.OS === 'android' && horsEcran) AccessibilityInfo.announceForAccessibility(message);
}

/** Annonce `message` à son apparition et à chaque changement (rien tant qu'il est vide). */
export function useAnnonce(message: string | null | undefined, { horsEcran = false }: Options = {}): void {
  useEffect(() => {
    if (message) annoncer(message, { horsEcran });
  }, [message, horsEcran]);
}

/**
 * Passage hors connexion, annoncé une fois depuis la racine : chaque onglet monté a son bandeau,
 * et chacun l'annonçait avec sa propre heure de mise à jour. Texte fixe, pour VoiceOver seulement :
 * sur Android, le bandeau visible porte la région « live ».
 */
export function useAnnonceHorsConnexion(): void {
  const enLigne = useEnLigne();
  const etaitEnLigne = useRef(enLigne);
  useEffect(() => {
    if (etaitEnLigne.current && !enLigne) annoncer(t('horsConnexion.annonce'));
    etaitEnLigne.current = enLigne;
  }, [enLigne]);
}

export type FamilleResultat = 'toutes' | 'ouvertes' | 'garde';

/**
 * Résultat d'un filtre, pour le lecteur d'écran : « 5 pharmacies de garde. La plus proche :
 * Pharmacie de la Paix, 0,8 km. » Une distance plutôt qu'un adjectif, comme à l'écran ;
 * « environ 0,8 km » quand la position n'a pas été relevée sur place.
 */
export function texteResultatFiltre(
  famille: FamilleResultat,
  nombre: number,
  plusProche: { nom: string; distance_m: number | null; latitude: number | null; position_confirmee: boolean } | undefined,
): string {
  if (nombre === 0) return t('annonces.aucune');
  const cle = famille === 'garde' ? 'annonces.gardes' : famille === 'ouvertes' ? 'annonces.ouvertes' : 'annonces.pharmacies';
  const total = t(cle, { count: nombre });
  if (!plusProche) return total;
  const proche =
    plusProche.distance_m === null
      ? t('annonces.plusProcheSansPosition', { nom: plusProche.nom })
      : t('annonces.plusProche', { nom: plusProche.nom, distance: environ(distanceKm(plusProche.distance_m), positionApproximative(plusProche)) });
  return `${total} ${proche}`;
}
