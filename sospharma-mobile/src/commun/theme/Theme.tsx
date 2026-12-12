import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, useColorScheme } from 'react-native';

import { usePreferences } from '../lib/preferences';
import { estHeureDeNuit, fuseauAppareil } from '../lib/temps';
import { espacements, hauteurs } from './espacements';
import { jetonsJour, jetonsNuit, type Jetons } from './jetons';
import { variantes } from './typographie';

export type NomTheme = 'jour' | 'nuit';

export type Theme = {
  nom: NomTheme;
  /** Palette de nuit : horaire, choix manuel, ou téléphone en apparence sombre (« auto »). */
  estNuit: boolean;
  /**
   * Nuit au sens du contenu (gardes en premier, conseil d'appeler avant de se déplacer) : de 19:00
   * à 06:00, heure du pays, ou mode « nuit » choisi à la main. L'apparence sombre du téléphone ne
   * change que la palette : à 12:00, les pharmacies ouvertes restent la bonne réponse.
   */
  nuitHoraire: boolean;
  /**
   * Vrai si le thème suit l'horaire et le téléphone (préférence « auto » : nuit de 19:00 à 06:00, heure
   * du pays, ou dès que le téléphone est en apparence sombre), faux s'il est choisi à la main ou forcé.
   */
  automatique: boolean;
  couleurs: Jetons;
  espacements: typeof espacements;
  hauteurs: typeof hauteurs;
  typo: typeof variantes;
};

function construireTheme(nom: NomTheme, automatique: boolean, nuitHoraire = nom === 'nuit'): Theme {
  return {
    nom,
    estNuit: nom === 'nuit',
    nuitHoraire,
    automatique,
    couleurs: nom === 'nuit' ? jetonsNuit : jetonsJour,
    espacements,
    hauteurs,
    typo: variantes,
  };
}

const ContexteTheme = createContext<Theme>(construireTheme('jour', true));

/**
 * Horloge partagée : se met à jour chaque minute, et aussitôt que l'app revient au premier plan
 * (les minuteries sont suspendues en arrière-plan : sans cela, l'app rouverte à 19:05 resterait
 * en thème jour jusqu'à la minute suivante).
 */
export function useMaintenant(intervalleMs = 60_000): Date {
  const [maintenant, setMaintenant] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setMaintenant(new Date()), intervalleMs);
    const abonnement = AppState.addEventListener('change', (etat) => {
      if (etat === 'active') setMaintenant(new Date());
    });
    return () => {
      clearInterval(id);
      abonnement.remove();
    };
  }, [intervalleMs]);
  return maintenant;
}

type Props = {
  children: ReactNode;
  /** Fuseau du pays (configuration de l'API) ; à défaut celui de l'appareil. */
  fuseau?: string | null;
  /** Force un thème (tests, aperçus). */
  forcer?: NomTheme;
};

export function FournisseurTheme({ children, fuseau, forcer }: Props) {
  const modeNuit = usePreferences((e) => e.modeNuit);
  const maintenant = useMaintenant();
  // Téléphone en apparence sombre : un écran clair éblouirait, même à 15 h.
  const telephoneSombre = useColorScheme() === 'dark';
  // Priorité : thème forcé (tests) > choix manuel (« jour » / « nuit ») > apparence du téléphone et horaire (« auto »).
  const theme = useMemo(() => {
    if (forcer) return construireTheme(forcer, false);
    if (modeNuit === 'jour') return construireTheme('jour', false);
    if (modeNuit === 'nuit') return construireTheme('nuit', false);
    const nuitHoraire = estHeureDeNuit(maintenant, fuseau ?? fuseauAppareil());
    return construireTheme(nuitHoraire || telephoneSombre ? 'nuit' : 'jour', true, nuitHoraire);
  }, [forcer, modeNuit, maintenant, fuseau, telephoneSombre]);
  return <ContexteTheme.Provider value={theme}>{children}</ContexteTheme.Provider>;
}

export function useTheme(): Theme {
  return useContext(ContexteTheme);
}
