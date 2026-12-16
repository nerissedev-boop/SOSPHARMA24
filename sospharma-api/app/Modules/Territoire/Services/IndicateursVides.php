<?php

declare(strict_types=1);

namespace App\Modules\Territoire\Services;

use App\Modules\Territoire\Contrats\CompteurPharmaciesVilles;
use App\Modules\Territoire\Contrats\ToursGardeVilles;
use App\Modules\Territoire\Contrats\UtilisateursVilles;
use Carbon\CarbonImmutable;

/** Indicateurs par défaut d'une ville tant qu'aucun module ne les fournit. */
final class IndicateursVides implements CompteurPharmaciesVilles, ToursGardeVilles, UtilisateursVilles
{
    public function pharmaciesParVille(array $villeIds): array
    {
        return array_fill_keys($villeIds, ['pharmacies' => 0, 'pharmacies_sans_position' => 0]);
    }

    public function toursParVille(array $villeIds, CarbonImmutable $maintenant): array
    {
        return array_fill_keys($villeIds, ['tour_en_cours' => null, 'prochain_tour' => null, 'tours_non_publies' => 0]);
    }

    public function utilisateursParVille(array $villeIds, CarbonImmutable $jour): array
    {
        return array_fill_keys($villeIds, ['installations' => 0, 'actifs_7_jours' => 0, 'actifs_30_jours' => 0]);
    }
}
