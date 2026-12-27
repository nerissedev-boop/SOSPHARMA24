import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { donneesOuErreur, estErreurAppel, useReactionErreur, type MiseAJourProposee, type NouvelleProposition, type PharmacieResume, type Proposition } from '@/commun/api';
import { alerte, t, useAnnonce, type Coordonnees } from '@/commun/lib';

import type { PhotoLocale } from '../types';
import { clesPropositions, creerProposition, envoyerFacade, lirePharmaciesAutour, lirePropositions } from './api';

/** « Mes propositions » de cet appareil. */
export function useMesPropositions() {
  return useQuery({
    queryKey: clesPropositions.mes,
    queryFn: async () => donneesOuErreur(await lirePropositions()),
  });
}

/**
 * Envoi en deux temps : la proposition, puis la façade. L'identifiant vient du téléphone :
 * après une coupure, un nouvel appui renvoie la même proposition (pas de doublon) et réessaie la photo.
 * Les erreurs de validation reviennent par champ ; `echecReseau` : l'envoi est à refaire.
 */
export function useEnvoyerProposition() {
  const reagir = useReactionErreur();
  const router = useRouter();
  const client = useQueryClient();
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [echecReseau, setEchecReseau] = useState<string | null>(null);
  useAnnonce(echecReseau, { horsEcran: true });
  const effacerErreurs = () => {
    setErreurs({});
    setEchecReseau(null);
  };
  const mutation = useMutation({
    mutationFn: async ({ corps, facade }: { corps: NouvelleProposition | MiseAJourProposee; facade: PhotoLocale }): Promise<Proposition> => {
      const proposition = donneesOuErreur(await creerProposition(corps));
      if (!proposition.photo_facade_recue) donneesOuErreur(await envoyerFacade(proposition.id, facade));
      return proposition;
    },
    onMutate: effacerErreurs,
    onSuccess: () => void client.invalidateQueries({ queryKey: clesPropositions.mes }),
    onError: (erreur) => {
      // Mise à jour déjà envoyée pour cette fiche : rien à corriger ici, la suite se lit dans « Mes propositions ».
      if (estErreurAppel(erreur) && erreur.code === 'CONFLICT') {
        alerte(t('proposer.dejaEnvoyee'), erreur.message, [
          { text: t('commun.fermer'), style: 'cancel' },
          { text: t('proposer.voirPropositions'), onPress: () => router.push('/propositions') },
        ]);
        return;
      }
      const reaction = reagir(erreur);
      if (reaction.type === 'formulaire') setErreurs(reaction.champs);
      else if (reaction.type === 'cache') setEchecReseau(`${reaction.message} ${t('proposer.renvoyer')}`);
    },
  });
  return { ...mutation, erreurs, echecReseau, effacerErreurs };
}

/**
 * Vérification avant envoi : pharmacies déjà connues à 100 m du repère.
 * Sans réseau ou en cas d'erreur, la liste est vide et l'envoi reste possible (l'équipe vérifiera).
 */
export function useVerificationAutour() {
  return useMutation({
    mutationFn: async (p: Coordonnees): Promise<{ proches: PharmacieResume[]; verifiee: boolean }> => {
      const r = await lirePharmaciesAutour(p);
      return r.success ? { proches: r.data, verifiee: true } : { proches: [], verifiee: false };
    },
  });
}
