<?php

declare(strict_types=1);

namespace App\Modules\Gardes\Services;

use App\Commun\Support\Dates;
use App\Modules\Gardes\Enums\StatutTour;
use App\Modules\Gardes\Models\Garde;
use App\Modules\Gardes\Models\TourGarde;
use App\Modules\Territoire\Contrats\ToursGardeVilles;
use Carbon\CarbonImmutable;

/**
 * Fournit à Territoire l'état des tours de chaque ville : le tour en cours (celui que montre l'app,
 * voir TourEnCours), le prochain publié, et les tours encore en brouillon qui ne sont pas passés.
 */
final class ToursParVille implements ToursGardeVilles
{
    public function toursParVille(array $villeIds, CarbonImmutable $maintenant): array
    {
        $resultat = array_fill_keys($villeIds, ['tour_en_cours' => null, 'prochain_tour' => null, 'tours_non_publies' => 0]);
        if ($villeIds === []) {
            return $resultat;
        }
        $instant = $maintenant->format('Y-m-d H:i:s');

        // Même choix que TourEnCours quand deux tours se recouvrent : le dernier validé.
        $enCours = TourGarde::query()->publies()
            ->whereIn('ville_id', $villeIds)
            ->where('debut', '<=', $instant)
            ->where('fin', '>', $instant)
            ->orderByDesc('valide_le')
            ->get(['id', 'id_public', 'ville_id', 'debut', 'fin'])
            ->unique('ville_id');
        $pharmacies = Garde::query()
            ->join('pharmacies', 'pharmacies.id', '=', 'gardes.pharmacie_id')
            ->where('pharmacies.actif', true)
            ->whereIn('gardes.tour_garde_id', $enCours->modelKeys())
            ->selectRaw('gardes.tour_garde_id, COUNT(DISTINCT gardes.pharmacie_id) AS n')
            ->groupBy('gardes.tour_garde_id')
            ->toBase()
            ->pluck('n', 'tour_garde_id');
        foreach ($enCours as $tour) {
            $resultat[$tour->ville_id]['tour_en_cours'] = [
                'id' => $tour->id_public,
                'debut' => Dates::iso($tour->debut),
                'fin' => Dates::iso($tour->fin),
                'pharmacies' => (int) ($pharmacies[$tour->id] ?? 0),
            ];
        }

        // Peu de tours publiés à l'avance (une ou deux semaines) : les lire tous reste léger.
        $prochains = TourGarde::query()->publies()
            ->whereIn('ville_id', $villeIds)
            ->where('debut', '>', $instant)
            ->orderBy('debut')
            ->get(['id', 'id_public', 'ville_id', 'debut', 'fin'])
            ->unique('ville_id');
        foreach ($prochains as $tour) {
            $resultat[$tour->ville_id]['prochain_tour'] = ['id' => $tour->id_public, 'debut' => Dates::iso($tour->debut), 'fin' => Dates::iso($tour->fin)];
        }

        $brouillons = TourGarde::query()
            ->whereIn('ville_id', $villeIds)
            ->where('statut', StatutTour::Brouillon->value)
            ->where('actif', true)
            ->where('fin', '>', $instant)
            ->selectRaw('ville_id, COUNT(*) AS n')
            ->groupBy('ville_id')
            ->toBase()
            ->pluck('n', 'ville_id');
        foreach ($brouillons as $villeId => $n) {
            $resultat[(int) $villeId]['tours_non_publies'] = (int) $n;
        }

        return $resultat;
    }
}
