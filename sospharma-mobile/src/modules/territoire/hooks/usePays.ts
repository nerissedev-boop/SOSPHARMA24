import { useQuery } from '@tanstack/react-query';

import { donneesOuErreur, type Pays } from '@/commun/api';
import { fuseauAppareil, usePreferences } from '@/commun/lib';

import { clesTerritoire, lirePays, lireVilles } from '../api';

const JOUR = 24 * 3600 * 1000;
const DEMI_HEURE = 30 * 60 * 1000;

/** Pays et leur configuration (urgences, indicatif, fuseau, couverture), gardés en cache. */
export function usePays() {
  return useQuery({
    queryKey: clesTerritoire.pays,
    queryFn: async () => donneesOuErreur(await lirePays()),
    staleTime: JOUR,
  });
}

/** Configuration du pays choisi. Jamais de constante de pays dans le code : tout vient d'ici. */
export function usePaysCourant(): { pays: Pays | undefined; fuseau: string; chargement: boolean } {
  const code = usePreferences((e) => e.paysCode);
  const requete = usePays();
  const pays = requete.data?.find((p) => p.code === code);
  return { pays, fuseau: pays?.fuseau ?? fuseauAppareil(), chargement: requete.isPending };
}

/**
 * Villes du pays. Relues toutes les 30 min, pas une fois par jour : une ville ouverte dans le
 * back-office restait « Bientôt » jusqu'à 24 h sur les téléphones (19 déc. 2026). La réponse est
 * courte ; le cache garde la liste hors connexion.
 */
export function useVilles(codePays: string) {
  return useQuery({
    queryKey: clesTerritoire.villes(codePays),
    queryFn: async () => donneesOuErreur(await lireVilles(codePays)),
    staleTime: DEMI_HEURE,
  });
}
