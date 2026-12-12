import { create } from 'zustand';

/**
 * Retour d'appel ou de trajet : l'usager appelle une pharmacie ou part vers elle avec Maps (ou
 * Plans, Yango), quitte l'app, puis revient. À son retour, une question discrète en bas d'écran :
 * « [Nom] a répondu ? » après un appel, « [Nom] était ouverte ? » après un trajet. « Non » envoie
 * un signalement (module Signalements). Rien n'oblige à répondre : la question s'efface d'elle-même.
 * Une seule question par pharmacie et par jour, et seulement après une vraie absence.
 * Envoyer l'adresse au chauffeur ne compte pas : rien ne dit que l'usager s'est déplacé.
 */

/**
 * Absence minimale après un appel. En deçà, l'usager a refermé le composeur sans vraiment appeler :
 * rien à demander. Un appel sans réponse, qui sonne jusqu'au bout, dépasse largement ce seuil.
 */
export const ABSENCE_MIN_APPEL_MS = 15_000;

/** Absence minimale après un trajet : en deçà, l'usager n'a pas eu le temps d'arriver. */
export const ABSENCE_MIN_TRAJET_MS = 5 * 60_000;

/** Ce qui a fait quitter l'app : on ne demande pas « était-elle ouverte » à qui n'a fait qu'appeler. */
export type MoyenVisite = 'appel' | 'trajet';

export type Visite = {
  id: string;
  nom: string;
  moyen: MoyenVisite;
  depuis: number;
  /** Temps de trajet estimé (écran Itinéraire) : plus long que 5 min, c'est lui le seuil. */
  trajetMin?: number;
};

type EtatVisite = {
  /** Pharmacie appelée ou rejointe, en attente du retour dans l'app. */
  enCours: Visite | null;
  /** Question à poser maintenant (bandeau affiché). */
  aDemander: Visite | null;
  /** Pharmacies déjà interrogées : identifiant → jour (toDateString). */
  dejaDemandees: Record<string, string>;
  commencer: (pharmacie: { id: string; nom: string }, moyen?: MoyenVisite, maintenant?: number, trajetMin?: number | null) => void;
  retourDansLApp: (maintenant?: number) => void;
  terminer: () => void;
};

const jour = (instant: number) => new Date(instant).toDateString();

function absenceMinimale({ moyen, trajetMin }: Visite): number {
  if (moyen === 'appel') return ABSENCE_MIN_APPEL_MS;
  return Math.max(ABSENCE_MIN_TRAJET_MS, (trajetMin ?? 0) * 60_000);
}

export const useVisite = create<EtatVisite>()((set, get) => ({
  enCours: null,
  aDemander: null,
  dejaDemandees: {},
  commencer: ({ id, nom }, moyen = 'appel', maintenant = Date.now(), trajetMin) => {
    // Un nouvel appel efface la question restée en suspens : l'usager est déjà passé à autre chose.
    if (get().dejaDemandees[id] === jour(maintenant)) return set({ aDemander: null });
    set({ enCours: { id, nom, moyen, depuis: maintenant, ...(trajetMin ? { trajetMin } : null) }, aDemander: null });
  },
  retourDansLApp: (maintenant = Date.now()) => {
    const { enCours, dejaDemandees } = get();
    if (!enCours) return;
    if (maintenant - enCours.depuis < absenceMinimale(enCours)) return set({ enCours: null });
    set({ enCours: null, aDemander: enCours, dejaDemandees: { ...dejaDemandees, [enCours.id]: jour(maintenant) } });
  },
  terminer: () => {
    if (get().aDemander) set({ aDemander: null });
  },
}));

/** Raccourci hors React (actions d'appel et de navigation). */
export function commencerVisite(pharmacie: { id: string; nom: string }, moyen: MoyenVisite = 'appel', trajetMin?: number | null): void {
  useVisite.getState().commencer(pharmacie, moyen, Date.now(), trajetMin);
}
