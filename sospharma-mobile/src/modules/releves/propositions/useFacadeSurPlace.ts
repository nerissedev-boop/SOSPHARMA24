import { useEffect, useState } from 'react';

import { alerte, isoUtc, ouvrirReglages, signalerErreur, t, type Coordonnees } from '@/commun/lib';
import { PRECISION_MAX_M, type EtatPosition } from '@/modules/releves/hooks/usePositionPrecise';
import { nouvelIdentifiantReleve } from '@/modules/releves/identifiant';
import { prendrePhoto } from '@/modules/releves/photos';
import type { PhotoLocale } from '@/modules/releves/types';

/**
 * Temps laissé au GPS après la photo. Android suspend le suivi de la position tant que l'appareil
 * photo est devant : la première position n'arrive qu'au retour dans l'app.
 */
export const ATTENTE_POSITION_MS = 15_000;

/** Position du téléphone au moment de la photo : celle qui part, quel que soit le lieu de l'envoi. */
export type PositionPhoto = Coordonnees & { precision: number; simulee?: boolean };

export type FacadeSurPlace = {
  /**
   * Propre à cette photo. L'API garde la première position reçue pour un identifiant : une photo
   * reprise avec l'ancien identifiant y resterait liée à l'ancienne position.
   */
  identifiant: string;
  photo: PhotoLocale;
  priseLe: number;
  position: PositionPhoto | null;
  /** Le GPS n'a rien donné d'assez précis à temps : la photo est à reprendre. */
  sansPosition: boolean;
};

/** Photo de la façade et position du téléphone à cet instant. `etat` : suivi de `usePositionPrecise`. */
export function useFacadeSurPlace(etat: EtatPosition) {
  const [facade, setFacade] = useState<FacadeSurPlace | null>(null);
  const [photoEnCours, setPhotoEnCours] = useState(false);

  const attenteDepuis = facade && !facade.position && !facade.sansPosition ? facade.priseLe : null;

  // Une position reçue avant la photo peut dater d'un autre endroit ; après l'attente, l'usager a pu repartir.
  if (
    facade &&
    attenteDepuis !== null &&
    etat.statut === 'ok' &&
    etat.precision <= PRECISION_MAX_M &&
    etat.recueLe >= attenteDepuis &&
    etat.recueLe <= attenteDepuis + ATTENTE_POSITION_MS
  ) {
    setFacade({ ...facade, position: { latitude: etat.latitude, longitude: etat.longitude, precision: etat.precision, simulee: etat.simulee } });
  }

  useEffect(() => {
    if (attenteDepuis === null) return undefined;
    const minuterie = setTimeout(
      () => setFacade((f) => (f && !f.position ? { ...f, sansPosition: true } : f)),
      attenteDepuis + ATTENTE_POSITION_MS - Date.now(),
    );
    return () => clearTimeout(minuterie);
  }, [attenteDepuis]);

  const photographier = async () => {
    setPhotoEnCours(true);
    try {
      const r = await prendrePhoto();
      if (r.statut === 'ok') {
        setFacade({ identifiant: nouvelIdentifiantReleve(), photo: r.photo, priseLe: r.priseLe, position: null, sansPosition: false });
      } else if (r.statut === 'refusee') {
        alerte(t('proposer.photoTitre'), t('proposer.cameraRefusee'), [
          { text: t('commun.annuler'), style: 'cancel' },
          { text: t('proposer.ouvrirReglages'), onPress: () => void ouvrirReglages() },
        ]);
      }
    } catch (e) {
      signalerErreur(e, { etape: 'photo-proposition' });
      alerte(t('proposer.photoTitre'), t('proposer.photoImpossible'));
    } finally {
      setPhotoEnCours(false);
    }
  };

  return { facade, photoEnCours, photographier };
}

/** Champs communs aux deux envois (nouvelle pharmacie, mise à jour) : la prise de vue, pas l'envoi. */
export function champsPriseDeVue({ identifiant, priseLe }: FacadeSurPlace, position: PositionPhoto) {
  return {
    identifiant,
    gps_latitude: position.latitude,
    gps_longitude: position.longitude,
    precision_m: position.precision,
    releve_le: isoUtc(new Date(priseLe)),
    position_simulee: position.simulee,
  };
}
