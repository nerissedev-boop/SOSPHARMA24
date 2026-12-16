<?php

declare(strict_types=1);

namespace App\Modules\Territoire\Services;

use App\Commun\Support\Dates;
use App\Modules\Territoire\Contrats\CompteurPharmaciesVilles;
use App\Modules\Territoire\Contrats\ToursGardeVilles;
use App\Modules\Territoire\Contrats\UtilisateursVilles;
use App\Modules\Territoire\Enums\TypeZone;
use App\Modules\Territoire\Models\Zone;

/**
 * De quoi décider d'ouvrir une ville depuis le back-office : communes, pharmacies, tours, téléphones.
 * Une requête par indicateur pour toutes les villes de la page, jamais une par ville.
 */
final class IndicateursVilles
{
    public function __construct(
        private readonly CompteurPharmaciesVilles $pharmacies,
        private readonly ToursGardeVilles $tours,
        private readonly UtilisateursVilles $utilisateurs,
    ) {}

    /**
     * @param  list<int>  $villeIds
     * @return array<int, array<string, mixed>> indexé par id interne de ville
     */
    public function pour(array $villeIds): array
    {
        if ($villeIds === []) {
            return [];
        }

        $maintenant = Dates::maintenant();
        $communes = Zone::query()
            ->whereIn('ville_id', $villeIds)
            ->where('type', TypeZone::Commune)
            ->where('actif', true)
            ->selectRaw('ville_id, COUNT(*) AS n')
            ->groupBy('ville_id')
            ->pluck('n', 'ville_id');
        $pharmacies = $this->pharmacies->pharmaciesParVille($villeIds);
        $tours = $this->tours->toursParVille($villeIds, $maintenant);
        // Jour UTC, comme les statistiques d'utilisateurs (UTC = heure d'Abidjan).
        $utilisateurs = $this->utilisateurs->utilisateursParVille($villeIds, $maintenant->startOfDay());

        $indicateurs = [];
        foreach ($villeIds as $id) {
            $indicateurs[$id] = [
                'communes' => (int) ($communes[$id] ?? 0),
                'pharmacies' => $pharmacies[$id]['pharmacies'] ?? 0,
                'pharmacies_sans_position' => $pharmacies[$id]['pharmacies_sans_position'] ?? 0,
                'tour_en_cours' => $tours[$id]['tour_en_cours'] ?? null,
                'prochain_tour' => $tours[$id]['prochain_tour'] ?? null,
                'tours_non_publies' => $tours[$id]['tours_non_publies'] ?? 0,
                'utilisateurs' => $utilisateurs[$id] ?? ['installations' => 0, 'actifs_7_jours' => 0, 'actifs_30_jours' => 0],
            ];
        }

        return $indicateurs;
    }
}
