<?php

declare(strict_types=1);

namespace App\Modules\Territoire\Http\Resources;

use App\Modules\Territoire\Models\Ville;
use Illuminate\Http\Request;

/**
 * Ville du tableau du back-office : la ville publique et ses indicateurs (IndicateursVilles).
 * Jamais servie par les routes publiques : les compteurs d'utilisateurs restent à l'équipe.
 *
 * @mixin Ville
 */
class VilleAdminResource extends VilleResource
{
    /** @param array<string, mixed> $indicateurs */
    public function __construct(Ville $ville, private readonly array $indicateurs)
    {
        parent::__construct($ville);
    }

    public function toArray(Request $request): array
    {
        return parent::toArray($request) + ['indicateurs' => $this->indicateurs];
    }
}
