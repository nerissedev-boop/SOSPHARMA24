<?php

declare(strict_types=1);

namespace App\Modules\Pharmacies\Services;

use App\Modules\Pharmacies\Models\Pharmacie;
use App\Modules\Territoire\Contrats\CompteurPharmaciesVilles;

/** Fournit à Territoire les pharmacies actives par ville, dont celles à la position encore à relever. */
final class CompteursParVille implements CompteurPharmaciesVilles
{
    public function pharmaciesParVille(array $villeIds): array
    {
        $resultat = array_fill_keys($villeIds, ['pharmacies' => 0, 'pharmacies_sans_position' => 0]);
        if ($villeIds === []) {
            return $resultat;
        }

        $lignes = Pharmacie::query()->actives()
            ->whereIn('ville_id', $villeIds)
            ->selectRaw('ville_id, COUNT(*) AS pharmacies, SUM(CASE WHEN latitude IS NULL OR longitude IS NULL THEN 1 ELSE 0 END) AS sans_position')
            ->groupBy('ville_id')
            ->toBase()
            ->get();
        foreach ($lignes as $ligne) {
            $resultat[(int) $ligne->ville_id] = ['pharmacies' => (int) $ligne->pharmacies, 'pharmacies_sans_position' => (int) $ligne->sans_position];
        }

        return $resultat;
    }
}
