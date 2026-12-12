import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { ouvrirReglages, positionSimulee, signalerErreur, usePreferences, useSession, type Coordonnees } from '@/commun/lib';

import type { PermissionPosition } from '../types';

/** Au-delà, le GPS ne répond pas (intérieur, téléphone lent) : on garde la dernière position connue. */
export const DELAI_GPS_MS = 10_000;
/** Absence après laquelle la position est relue au retour dans l'app : on a pu se déplacer. */
export const ABSENCE_AVANT_RELECTURE_MS = 10 * 60 * 1000;

const versCoordonnees = (l: Location.LocationObject): Coordonnees => ({ latitude: l.coords.latitude, longitude: l.coords.longitude });

/**
 * Position fraîche, en haute précision. Si le GPS ne répond pas à temps, la dernière position
 * connue du téléphone, quel que soit son âge ; null si le téléphone n'en a aucune.
 * L'autorisation doit déjà être accordée.
 */
export async function lirePositionFraiche(delaiMs = DELAI_GPS_MS): Promise<Coordonnees | null> {
  const simulee = positionSimulee();
  if (simulee) return simulee;
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const expiration = new Promise<null>((resoudre) => {
    minuterie = setTimeout(() => resoudre(null), delaiMs);
  });
  try {
    const fraiche = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), expiration]);
    if (fraiche) return versCoordonnees(fraiche);
  } catch (e) {
    // GPS coupé dans les réglages rapides : la dernière position connue vaut mieux que rien.
    signalerErreur(e, { etape: 'position-fraiche' });
  } finally {
    clearTimeout(minuterie);
  }
  const derniere = await Location.getLastKnownPositionAsync();
  return derniere ? versCoordonnees(derniere) : null;
}

/**
 * Position GPS (expo-location). La position n'est jamais enregistrée ni envoyée
 * ailleurs qu'aux recherches. En mode démo, une position simulée à Cocody est utilisée
 * (EXPO_PUBLIC_POSITION_SIMULEE) pour que les données fictives d'Abidjan s'affichent.
 * La lecture en fond (lancement, retour dans l'app) est faite par `useSuiviPosition`.
 */
export function usePosition() {
  const position = useSession((e) => e.position);
  const definirPosition = useSession((e) => e.definirPosition);
  const [permission, setPermission] = useState<PermissionPosition>('inconnue');
  const [enCours, setEnCours] = useState(false);

  const actualiser = useCallback(
    async (demander = false): Promise<Coordonnees | null> => {
      setEnCours(true);
      try {
        let { status } = await Location.getForegroundPermissionsAsync();
        if (status !== Location.PermissionStatus.GRANTED && demander) {
          status = (await Location.requestForegroundPermissionsAsync()).status;
        }
        const accordee = status === Location.PermissionStatus.GRANTED;
        setPermission(accordee ? 'accordee' : status === Location.PermissionStatus.DENIED ? 'refusee' : 'inconnue');
        if (!accordee) return null;
        const simulee = positionSimulee();
        if (simulee) {
          definirPosition(simulee);
          return simulee;
        }
        const derniere = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 });
        const lue = derniere ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
        const p = versCoordonnees(lue);
        definirPosition(p);
        return p;
      } catch (e) {
        signalerErreur(e, { etape: 'position' });
        return null;
      } finally {
        setEnCours(false);
      }
    },
    [definirPosition],
  );

  return { position, permission, enCours, actualiser };
}

/**
 * Tient la position à jour sans jamais bloquer l'affichage : à l'ouverture de l'app, puis au retour
 * au premier plan après 10 min ou plus. Les écrans gardent l'ancienne position et se mettent à jour
 * quand la nouvelle arrive. Rien sans autorisation (on ne la demande pas ici), ni quand la zone a
 * été choisie à la main : les distances partent alors du centre de cette commune.
 */
export function useSuiviPosition() {
  const definirPosition = useSession((e) => e.definirPosition);
  const enCours = useRef(false);
  const quitteeLe = useRef<number | null>(null);

  const relire = useCallback(async () => {
    if (enCours.current || usePreferences.getState().zone?.source === 'manuelle') return;
    enCours.current = true;
    try {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== Location.PermissionStatus.GRANTED) return;
      // Premier affichage : la dernière position connue tout de suite, la liste n'attend pas le GPS.
      if (!useSession.getState().position && !positionSimulee()) {
        const derniere = await Location.getLastKnownPositionAsync();
        if (derniere) definirPosition(versCoordonnees(derniere));
      }
      const p = await lirePositionFraiche();
      if (p) definirPosition(p);
    } catch (e) {
      signalerErreur(e, { etape: 'suivi-position' });
    } finally {
      enCours.current = false;
    }
  }, [definirPosition]);

  useEffect(() => {
    void relire();
    const abonnement = AppState.addEventListener('change', (etat) => {
      if (etat === 'active') {
        const absence = quitteeLe.current === null ? 0 : Date.now() - quitteeLe.current;
        quitteeLe.current = null;
        if (absence >= ABSENCE_AVANT_RELECTURE_MS) void relire();
      } else if (etat === 'background' && quitteeLe.current === null) {
        quitteeLe.current = Date.now();
      }
    });
    return () => abonnement.remove();
  }, [relire]);
}

/**
 * Autorisation de position, relue au retour dans l'app (l'usager a pu la changer dans les réglages).
 * null tant qu'elle n'est pas lue : rien ne s'affiche sur une supposition.
 */
export function useAutorisationPosition() {
  const [etat, setEtat] = useState<{ permission: PermissionPosition; peutDemander: boolean } | null>(null);

  const lire = useCallback(async () => {
    try {
      const r = await Location.getForegroundPermissionsAsync();
      const permission = r.status === Location.PermissionStatus.GRANTED ? 'accordee' : r.status === Location.PermissionStatus.DENIED ? 'refusee' : 'inconnue';
      // canAskAgain absent (iOS ancien, mocks) : on tente la demande, le système dira non s'il le faut.
      setEtat({ permission, peutDemander: r.canAskAgain !== false });
      return { permission, peutDemander: r.canAskAgain !== false };
    } catch (e) {
      signalerErreur(e, { etape: 'autorisation-position' });
      return null;
    }
  }, []);

  useEffect(() => {
    const minuterie = setTimeout(() => void lire(), 0);
    const abonnement = AppState.addEventListener('change', (e) => {
      if (e === 'active') void lire();
    });
    return () => {
      clearTimeout(minuterie);
      abonnement.remove();
    };
  }, [lire]);

  return { autorisation: etat, relireAutorisation: lire };
}

/**
 * « Me localiser » : demande l'autorisation ; si Android ne la propose plus, ouvre les réglages du
 * téléphone (le retour dans l'app relance la lecture). Une zone choisie à la main repasse en zone
 * « position » dès que la position arrive.
 */
export function useMeLocaliser() {
  const definirPosition = useSession((e) => e.definirPosition);
  const definirZone = usePreferences((e) => e.definirZone);
  const [enCours, setEnCours] = useState(false);
  const attendReglages = useRef(false);

  const localiser = useCallback(
    async (depuisReglages = false) => {
      setEnCours(true);
      try {
        const actuelle = await Location.getForegroundPermissionsAsync();
        let accordee = actuelle.status === Location.PermissionStatus.GRANTED;
        if (!accordee && !depuisReglages) {
          if (actuelle.canAskAgain === false) {
            attendReglages.current = true;
            await ouvrirReglages();
            return;
          }
          accordee = (await Location.requestForegroundPermissionsAsync()).status === Location.PermissionStatus.GRANTED;
        }
        if (!accordee) return;
        const p = await lirePositionFraiche();
        if (!p) return;
        definirPosition(p);
        const zone = usePreferences.getState().zone;
        if (zone?.source === 'manuelle') definirZone({ ...zone, source: 'position' });
      } catch (e) {
        signalerErreur(e, { etape: 'me-localiser' });
      } finally {
        setEnCours(false);
      }
    },
    [definirPosition, definirZone],
  );

  // Retour des réglages : si l'autorisation a été donnée là-bas, la position est lue sans nouvel appui.
  useEffect(() => {
    const abonnement = AppState.addEventListener('change', (e) => {
      if (e !== 'active' || !attendReglages.current) return;
      attendReglages.current = false;
      void localiser(true);
    });
    return () => abonnement.remove();
  }, [localiser]);

  return { localiser: () => void localiser(), enCours };
}
