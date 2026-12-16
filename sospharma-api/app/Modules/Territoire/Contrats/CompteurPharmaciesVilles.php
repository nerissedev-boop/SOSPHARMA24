<?php

declare(strict_types=1);

namespace App\Modules\Territoire\Contrats;

/**
 * Pharmacies actives par ville, pour le tableau des villes du back-office et l'ouverture d'une ville.
 * Territoire ne connaît pas les pharmacies : le module Pharmacies fournit l'implémentation.
 */
interface CompteurPharmaciesVilles
{
    /**
     * @param  list<int>  $villeIds
     * @return array<int, array{pharmacies: int, pharmacies_sans_position: int}> indexé par id interne de ville
     */
    public function pharmaciesParVille(array $villeIds): array;
}
