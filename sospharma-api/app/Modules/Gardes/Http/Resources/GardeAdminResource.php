<?php

declare(strict_types=1);

namespace App\Modules\Gardes\Http\Resources;

use App\Commun\Support\Dates;
use App\Modules\Gardes\Models\Garde;
use App\Modules\Pharmacies\Models\TelephonePharmacie;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Une pharmacie de garde pour l'écran « De garde » du back-office : la fiche telle que l'équipe
 * l'appelle (numéros, repère) et ce qui reste à vérifier (confirmation, position).
 *
 * @mixin Garde
 */
class GardeAdminResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $pharmacie = $this->pharmacie;
        $tour = $this->tour;

        return [
            'id' => $this->id_public,
            'debut' => Dates::iso($this->debut),
            'fin' => Dates::iso($this->fin),
            'confirmee_le' => Dates::iso($this->confirmee_le),
            'tour' => ['id' => $tour->id_public, 'debut' => Dates::iso($tour->debut), 'fin' => Dates::iso($tour->fin)],
            'ville' => ['id' => $tour->ville->id_public, 'nom' => $tour->ville->nom],
            'pharmacie' => [
                'id' => $pharmacie->id_public,
                'nom' => $pharmacie->nom,
                'adresse' => $pharmacie->adresse !== '' ? $pharmacie->adresse : null,
                'quartier' => $pharmacie->quartier,
                'commune' => $pharmacie->zone?->nom,
                'telephones' => $pharmacie->telephones->map(fn (TelephonePharmacie $t): array => [
                    'numero' => $t->numero,
                    'principal' => $t->rang === 1,
                    'whatsapp' => $t->whatsapp,
                ])->values()->all(),
                // relevee : mesurée sur place ; approximative : OSM, import ou saisie ; a_confirmer : aucune.
                'position' => match (true) {
                    $pharmacie->latitude === null => 'a_confirmer',
                    $pharmacie->position_confirmee_le === null => 'approximative',
                    default => 'relevee',
                },
                'position_confirmee_le' => Dates::iso($pharmacie->position_confirmee_le),
            ],
        ];
    }
}
