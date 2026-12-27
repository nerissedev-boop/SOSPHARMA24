/** Formats renvoyés par l'API (voir sospharma-api/README.md, « Format des réponses »). */

export interface Pagination {
  page: number;
  per_page: number;
  total: number;
  last_page: number;
}

export interface Page<T> {
  donnees: T[];
  pagination: Pagination;
  /** Le reste de `meta` (compteurs d'une liste, instant…). */
  meta?: Record<string, unknown>;
}

export interface Reference {
  id: string;
  nom: string;
}

export type Role = 'admin' | 'editeur_ville' | 'pharmacien' | 'agent_terrain';

export interface Compte {
  id: string;
  nom: string;
  email: string;
  role: Role;
  ville: Reference | null;
  villes: Reference[];
  pharmacies: Reference[];
  actif: boolean;
  derniere_connexion_le: string | null;
  cree_le: string | null;
}

export interface Plage {
  jour: number;
  ouverture: string;
  fermeture: string;
}

export interface AssurancePharmacie {
  id: string;
  nom: string;
  slug: string;
  type: string;
  actif: boolean;
  tiers_payant: boolean;
  remarque: string | null;
  verifiee_le: string | null;
}

export interface Pharmacie {
  id: string;
  nom: string;
  /** Pharmacien titulaire (« M. KOFFI Alain ») : back-office seulement. */
  pharmacien: string | null;
  adresse: string;
  quartier: string | null;
  ville: Reference | null;
  zone: Reference | null;
  telephone: string | null;
  whatsapp: string | null;
  position: { lat: number; lng: number } | null;
  /** Relevé sur place (agent, pharmacie, ou case cochée au back-office) ; null : position approximative. */
  position_confirmee_le: string | null;
  h24: boolean;
  services: string[];
  photo_facade: string | null;
  assurances: AssurancePharmacie[];
  horaires: Plage[] | null;
  verifiee_le: string | null;
  actif: boolean;
  cree_le: string | null;
  modifie_le: string | null;
}

/** Un numéro d'une fiche (GET admin/pharmacies/{id}/telephones), le principal en premier. */
export interface TelephonePharmacie {
  id: string;
  /** Format international : +2250707123456. */
  numero: string;
  rang: number;
  /** Rang 1 : le numéro du bouton « Appeler » dans l'app. */
  principal: boolean;
  whatsapp: boolean;
  /** Date de la dernière réponse d'une personne, oui ou non ; null : personne n'a encore vérifié. */
  whatsapp_confirme_le: string | null;
  origine: string;
}

export interface ChampsReleve {
  nom?: string;
  adresse?: string;
  quartier?: string | null;
  telephone?: string | null;
  whatsapp?: string | null;
  /** Noms libres d'assurances absentes du référentiel. */
  assurances_proposees?: string[];
}

/** Relevé d'un agent terrain ou proposition d'un usager (GET admin/releves). */
export interface Releve {
  id: string;
  type: 'creation' | 'mise_a_jour';
  statut: 'envoye' | 'valide' | 'a_corriger' | 'rejete';
  origine: 'agent' | 'public';
  commentaire: string | null;
  ville: Reference | null;
  /** Vide une fois les données de l'usager effacées. */
  position: { lat: number; lng: number } | null;
  precision_m: number | null;
  /** Envoi d'usager : photo d'origine et position effacées, 12 mois après la décision. */
  donnees_effacees_le?: string | null;
  champs: ChampsReleve;
  /** Nom de la fiche visée. Ce champ et les suivants manquent sur une API pas encore à jour. */
  pharmacie_nom?: string | null;
  /** Distance entre la photo et la fiche, figée à la réception. */
  ecart_fiche_m?: number | null;
  /** Le téléphone déclare une position donnée par une application, pas par son GPS. */
  position_simulee?: boolean | null;
  /** Champs que l'équipe n'a pas repris à la validation. */
  champs_ecartes?: string[];
  /** Codes de `ALERTES_RELEVE` ; un code inconnu reste affiché tel quel. */
  alertes?: string[];
  photos: { id: string; type: 'facade' | 'enseigne' | 'horaires' }[];
  releve_le: string;
  recu_le: string;
  traite_le: string | null;
  agent: Reference | null;
  /** Proposition d'usager : ce que l'équipe a fait des précédentes du même téléphone. */
  appareil: { acceptees: number; refusees: number } | null;
  traite_par: Reference | null;
}

/** GET admin/releves/{id}. */
export interface ReleveDetail extends Releve {
  pharmacie: (Reference & { actif: boolean; photo_facade?: string | null }) | null;
  /** Autres relevés à traiter sur la même fiche. */
  autres_en_attente?: { id: string; origine: Releve['origine']; releve_le: string }[];
  comparaison: {
    champ: string;
    avant: unknown;
    apres: unknown;
    modifie: boolean;
    /** Position seulement : distance entre la fiche et le relevé. */
    ecart_m?: number;
  }[];
  /** Pharmacies connues à moins de 100 m. */
  doublons: (Reference & {
    telephone: string | null;
    distance_m: number;
    photo_facade?: string | null;
    actif: boolean;
    ecarte_par_usager: boolean;
  })[];
}

export type StatutSignalement = 'nouveau' | 'traite' | 'rejete';

export interface Signalement {
  id: string;
  pharmacie: (Reference & Partial<Pharmacie>) | null;
  motif: string;
  motif_libelle: string;
  precisions: string | null;
  statut: StatutSignalement;
  commentaire: string | null;
  traite_par: Reference | null;
  traite_le: string | null;
  cree_le: string | null;
}

export interface MessageSupport {
  id: string;
  sujet: string;
  message: string;
  contact: string | null;
  a_une_capture: boolean;
  capture_url: string | null;
  statut: 'nouveau' | 'traite';
  traite_le: string | null;
  cree_le: string | null;
}

export interface Garde {
  id: string;
  tour: string | null;
  statut_tour: string | null;
  pharmacie: { id: string; nom: string; zone: string | null } | null;
  debut: string | null;
  fin: string | null;
  confirmee_le: string | null;
}

export interface TourGarde {
  id: string;
  ville: Reference | null;
  secteur: Reference | null;
  debut: string;
  fin: string;
  statut: 'brouillon' | 'publie';
  saisi_par: Reference | null;
  valide_par: Reference | null;
  valide_le: string | null;
  nombre_gardes: number | null;
  gardes: Garde[] | null;
  cree_le: string | null;
}

export interface ProblemeControle {
  type: string;
  message: string;
  bloquant: boolean;
  [cle: string]: unknown;
}

export interface Controle {
  tour: string;
  publiable: boolean;
  problemes: ProblemeControle[];
}

export type ActionListe = 'rattacher' | 'creer' | 'ignorer';

export interface EntreeAnalysee {
  rang: number;
  statut: string;
  action_proposee: ActionListe;
  methode: string | null;
  alertes: string[];
  pharmacie: { id: string; nom: string; telephone: string | null } | null;
  liste: {
    section: string | null;
    nom: string;
    pharmacien: string | null;
    telephones: string[];
    telephones_invalides: string[];
    telephones_corriges: boolean;
    repere: string | null;
    nouvelle: boolean;
    texte: string;
  };
}

export interface AnalyseListe {
  premier_jour: string | null;
  dernier_jour: string | null;
  pharmacies: EntreeAnalysee[];
}

export interface BilanImport {
  premier_jour: string | null;
  dernier_jour: string | null;
  tours: { ville: string; tour: string | null; etat: string; gardes: number }[];
  fiches_creees: number;
  telephones_completes: number;
  adresses_completees: number;
  ignorees: { rang: number; nom: string; raison: string }[];
}

export interface Pays {
  code: string;
  nom: string;
}

export interface Ville {
  id: string;
  nom: string;
}

/** L'app ne propose que les villes ouvertes ; une ville « bientôt » y est annoncée sans pharmacies. */
export type StatutVille = 'ouverte' | 'bientot';

export interface IndicateursVille {
  communes: number;
  pharmacies: number;
  pharmacies_sans_position: number;
  tour_en_cours: { id: string; debut: string; fin: string; pharmacies: number } | null;
  prochain_tour: { id: string; debut: string; fin: string } | null;
  tours_non_publies: number;
  utilisateurs: { installations: number; actifs_7_jours: number; actifs_30_jours: number };
}

/** GET admin/villes : la ville et de quoi juger si elle est prête à ouvrir. */
export interface VilleAdmin extends Ville {
  statut: StatutVille;
  pays: string | null;
  centre: { lat: number; lng: number };
  actif: boolean;
  indicateurs: IndicateursVille;
}

/** Ville connue mais pas encore en base, avec son centre (GET admin/villes/catalogue). */
export interface VilleCatalogue {
  nom: string;
  centre: { lat: number; lng: number };
}

/** Nom de la colonne commune qui n'est ni une ville ni une commune en base. */
export interface VilleInconnue {
  nom: string;
  lignes: number;
  /** Nom en base très proche : sans doute une faute de frappe. */
  suggestion: string | null;
}

export interface LigneImportPharmacie {
  ligne: number;
  nom: string;
  action: 'creer' | 'mettre_a_jour' | 'inchangee' | 'ambigue' | 'erreur' | 'retiree';
  pharmacie: Reference | null;
  /** Fiche reconnue mais désactivée ; absent des anciennes versions de l'API et des lignes sans fiche. */
  desactivee?: boolean;
  methode: 'id' | 'telephone' | 'nom' | null;
  changements: string[];
  messages: string[];
  /** Ce qui a été lu dans le fichier (téléphones au format +225…). */
  valeurs?: {
    /** Absent des anciennes versions de l'API. */
    pharmacien?: string | null;
    adresse: string | null;
    quartier: string | null;
    commune: string | null;
    /** Premier numéro lu, le principal. */
    telephone: string | null;
    /** Tous les numéros lus (« / » ou « | » dans la cellule) ; absent des anciennes versions de l'API. */
    telephones?: string[];
    whatsapp: string | null;
    position: { lat: number; lng: number } | null;
    h24: boolean | null;
    services: string[];
    assurances: string[];
  };
  /** Liste de plusieurs villes : ville de la ligne (`null` si elle est vide ou inconnue). */
  ville?: string | null;
  /** Mise à jour : valeur actuelle de la fiche pour chaque champ qui change. */
  avant?: Record<string, unknown>;
}

export interface BilanImportPharmacies {
  simulation: boolean;
  creees: number;
  mises_a_jour: number;
  inchangees: number;
  ambigues: number;
  erreurs: number;
  /** Lignes retirées à la main dans l'aperçu (absent des anciennes versions de l'API). */
  retirees?: number;
  lignes: LigneImportPharmacie[];
}

/** Brouillon de tour d'une ville tiré de la liste de garde en tableur. */
export interface TourListeGarde {
  ville: string;
  /** `null` en simulation quand le brouillon est à créer. */
  tour: string | null;
  etat: 'cree' | 'remplace' | 'deja_publie';
  gardes: number;
  debut: string;
  fin: string;
}

/**
 * Liste de garde en tableur (POST admin/listes-garde/import avec `fichier`) : le bilan de l'import des pharmacies,
 * la période et un brouillon par ville (sans `ville` choisie : chaque ville de la colonne commune).
 */
export interface BilanListeGardeTableur extends BilanImportPharmacies {
  premier_jour: string;
  dernier_jour: string;
  tours: TourListeGarde[];
  /** Import « Plusieurs villes » seulement ; absent des anciennes versions de l'API. */
  villes_inconnues?: VilleInconnue[];
}

export type Regroupement = 'jour' | 'semaine' | 'mois';

/** GET admin/statistiques/utilisateurs : téléphones anonymes, une activité par jour au plus. */
export interface StatistiquesUtilisateurs {
  periode: { du: string; au: string; regroupement: Regroupement };
  totaux: {
    /** Depuis toujours (une réinstallation compte comme une nouvelle). */
    installations: number;
    /** Le jour `periode.au`, et sur les 7 et 30 jours qui finissent ce jour-là. */
    actifs_jour: number;
    actifs_7_jours: number;
    actifs_30_jours: number;
    par_plateforme: { android: number; ios: number; inconnue: number };
  };
  /** Une entrée par période, zéros compris, dans l'ordre chronologique. */
  series: {
    debut: string;
    installations: number;
    actifs: number;
    actifs_android: number;
    actifs_ios: number;
  }[];
}

/** Une pharmacie de garde de l'écran « De garde » (GET /admin/gardes). */
export interface GardeAdmin {
  id: string;
  debut: string;
  fin: string;
  confirmee_le: string | null;
  tour: { id: string; debut: string; fin: string };
  ville: Reference;
  pharmacie: {
    id: string;
    nom: string;
    adresse: string | null;
    quartier: string | null;
    commune: string | null;
    telephones: { numero: string; principal: boolean; whatsapp: boolean }[];
    /** relevee : mesurée sur place ; approximative : OSM, import, saisie ; a_confirmer : aucune. */
    position: 'relevee' | 'approximative' | 'a_confirmer';
    position_confirmee_le: string | null;
  };
}

export interface CompteursGardes {
  toutes: number;
  villes: number;
  par_ville: Record<string, number>;
  /** Présent sous un filtre d'état : le nombre par ville après ce filtre. */
  par_ville_filtre?: Record<string, number>;
  /** Par ville puis commune, sur ce qui est listé (filtre d'état compris). */
  par_commune?: Record<string, Record<string, number>>;
  non_confirmees: number;
  position_a_confirmer: number;
  un_numero: number;
}
