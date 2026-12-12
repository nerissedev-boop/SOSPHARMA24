import { useIsFocused } from 'expo-router';
import { useEffect, useId, useRef, type RefObject } from 'react';
import type { HostInstance } from 'react-native';
import { create } from 'zustand';

/**
 * Éléments posés en bas de l'écran au premier plan : barre d'onglets, pied fixe, carte posée sur le
 * plan. Une question qui s'affiche en bas (retour de visite) se place au-dessus d'eux plutôt que de
 * masquer « Appeler » ou les onglets. Un écran recouvert par un autre (onglets sous la fiche) retire
 * les siens : ils sont encore montés, mais invisibles.
 */
type EtatReservesBas = {
  elements: Record<string, RefObject<HostInstance | null>>;
  poser: (cle: string, element: RefObject<HostInstance | null>) => void;
  retirer: (cle: string) => void;
};

export const useReservesBas = create<EtatReservesBas>()((set) => ({
  elements: {},
  poser: (cle, element) => set(({ elements }) => ({ elements: { ...elements, [cle]: element } })),
  retirer: (cle) =>
    set(({ elements }) => {
      const { [cle]: _retire, ...autres } = elements;
      return { elements: autres };
    }),
}));

/** À poser (`ref`) sur la vue d'un élément collé en bas de l'écran. */
export function useReserveBas(): RefObject<HostInstance | null> {
  const cle = useId();
  const ref = useRef<HostInstance>(null);
  const auPremierPlan = useIsFocused();
  const poser = useReservesBas((e) => e.poser);
  const retirer = useReservesBas((e) => e.retirer);
  useEffect(() => {
    if (!auPremierPlan) return undefined;
    poser(cle, ref);
    return () => retirer(cle);
  }, [auPremierPlan, cle, poser, retirer]);
  return ref;
}

/**
 * Haut du plus haut de ces éléments, en points depuis le haut de la fenêtre ; `null` s'il n'y en a
 * aucun. Mesuré au moment de l'appel : une carte qui vient de monter du bas est à sa place finale.
 */
export function mesurerReserveBas(): Promise<number | null> {
  const vues = Object.values(useReservesBas.getState().elements)
    .map((ref) => ref.current)
    .filter((vue): vue is HostInstance => vue !== null);
  if (vues.length === 0) return Promise.resolve(null);
  return Promise.all(
    vues.map(
      (vue) =>
        new Promise<number | null>((resoudre) => {
          // Vue détachée (écran qui se démonte) : hauteur nulle, ignorée.
          vue.measureInWindow((_x, y, _largeur, hauteur) => resoudre(hauteur > 0 ? y : null));
        }),
    ),
  ).then((hauts) => {
    const mesures = hauts.filter((h): h is number => h !== null);
    return mesures.length > 0 ? Math.min(...mesures) : null;
  });
}

/** Vrai s'il y a quelque chose à mesurer (sinon la question se place tout de suite au-dessus de la zone sûre). */
export function aDesReservesBas(): boolean {
  return Object.values(useReservesBas.getState().elements).some((ref) => ref.current !== null);
}
