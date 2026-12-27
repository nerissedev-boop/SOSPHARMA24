<?php

declare(strict_types=1);

namespace App\Modules\Releves\Services;

use App\Modules\Pharmacies\Contrats\EditionFichesPharmacies;
use App\Modules\Releves\Models\Releve;
use App\Modules\Territoire\Services\ZoneDepuisPosition;

/**
 * Ce que les ressources montrent et que la table des relevés ne contient pas : la fiche visée, et une position
 * hors de toute commune. Une requête par information et non par relevé.
 */
final class ContexteReleves
{
    public function __construct(
        private readonly EditionFichesPharmacies $fiches,
        private readonly ZoneDepuisPosition $zones,
    ) {}

    /** Pose « pharmacie_id_public » et « pharmacie_nom ». */
    public function ajouterFiches(Releve ...$releves): void
    {
        $identites = $this->fiches->identites(array_values(array_unique(array_filter(array_map(fn (Releve $r): ?int => $r->pharmacie_id, $releves)))));
        foreach ($releves as $releve) {
            $fiche = $identites[$releve->pharmacie_id] ?? null;
            $releve->setAttribute('pharmacie_id_public', $fiche['id'] ?? null);
            $releve->setAttribute('pharmacie_nom', $fiche['nom'] ?? null);
        }
    }

    /** Pose « hors_zone » : seule une mise à jour d'usager peut arriver d'une position sans commune connue. */
    public function ajouterHorsZone(Releve ...$releves): void
    {
        $positions = [];
        foreach ($releves as $cle => $releve) {
            if ($releve->estMiseAJourUsager() && ! $releve->estEfface()) {
                $positions[$cle] = ['lat' => $releve->lat(), 'lng' => $releve->lng()];
            }
        }
        foreach ($this->zones->horsCommune($positions) as $cle) {
            $releves[$cle]->setAttribute('hors_zone', true);
        }
    }
}
