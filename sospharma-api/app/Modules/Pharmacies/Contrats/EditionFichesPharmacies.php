<?php

declare(strict_types=1);

namespace App\Modules\Pharmacies\Contrats;

use App\Commun\Geo\Rectangle;
use Carbon\CarbonInterface;

/**
 * Partie publique du module Pharmacies pour les modules au-dessus (Relevés) :
 * lire des fiches et les créer ou les mettre à jour sans toucher au modèle ni aux tables.
 *
 * Champs acceptés par creer() et mettreAJour() (tous facultatifs en mise à jour) :
 *   nom, adresse, quartier, h24 (bool), services (list<string>),
 *   telephone (E.164, devient le numéro principal ; les autres numéros de la fiche restent),
 *   whatsapp (E.164, devient le numéro marqué WhatsApp),
 *   horaires (list<{jour, ouverture, fermeture}>, remplace toutes les plages),
 *   assurances (list<{id: as_…, tiers_payant?: bool, remarque?: string}>, remplace toutes les assurances).
 * Les écritures marquent la fiche « vérifiée maintenant », sauf demande contraire. Elles doivent être appelées dans la transaction de l'appelant.
 * Les coordonnées passées à creer() et mettreAJour() sont tenues pour mesurées sur place (position confirmée).
 */
interface EditionFichesPharmacies
{
    /**
     * Fiches dont la position tombe dans le rectangle (présélection ; la distance exacte est à calculer par l'appelant).
     *
     * @return list<FichePharmacie>
     */
    public function dansRectangle(Rectangle $rectangle, bool $activesSeulement = true, int $max = 200): array;

    public function parIdPublic(string $idPublic): ?FichePharmacie;

    public function parId(int $id): ?FichePharmacie;

    /**
     * Identifiant public et nom de plusieurs fiches en une requête (listes).
     *
     * @param  list<int>  $ids
     * @return array<int, array{id: string, nom: string}> par identifiant interne
     */
    public function identites(array $ids): array;

    /** @param array<string, mixed> $champs */
    public function creer(array $champs, float $lat, float $lng, int $villeId): FichePharmacie;

    /**
     * @param  array<string, mixed>  $champs
     * @param  bool  $verifiee  faux : la date de vérification de la fiche ne bouge pas (rien n'a été vérifié)
     */
    public function mettreAJour(int $pharmacieId, array $champs, ?float $lat = null, ?float $lng = null, bool $verifiee = true): FichePharmacie;

    /**
     * Rend publique une photo de façade (chemin sur le disque « public »).
     *
     * @return string|null chemin de l'ancienne photo, que l'appelant peut supprimer après validation de la transaction
     */
    public function definirPhotoFacade(int $pharmacieId, string $cheminPublic): ?string;

    /**
     * Reprise de l'existant : date la position actuelle comme mesurée sur place le $le, si elle a des
     * coordonnées et n'est pas déjà confirmée. Ne touche ni aux coordonnées ni à la vérification de la fiche.
     *
     * @return bool vrai si la fiche a été modifiée
     */
    public function confirmerPosition(int $pharmacieId, CarbonInterface $le): bool;

    /**
     * Assurances (identifiants publics) inconnues, désactivées ou d'un autre pays que la ville.
     *
     * @param  list<string>  $idsPublics
     * @return list<string>
     */
    public function assurancesInconnues(int $villeId, array $idsPublics): array;

    /**
     * Noms libres d'assurances absentes du référentiel, à valider par l'équipe.
     *
     * @param  list<string>  $noms
     * @return int nombre de propositions créées
     */
    public function proposerAssurances(int $villeId, ?int $pharmacieId, array $noms, ?int $auteurId, ?int $releveId): int;
}
