<?php

declare(strict_types=1);

namespace App\Modules\Territoire\Contrats;

use Carbon\CarbonImmutable;

/**
 * État des tours de garde par ville (en cours, prochain, en attente de publication).
 * Fourni par le module Gardes.
 */
interface ToursGardeVilles
{
    /**
     * @param  list<int>  $villeIds
     * @return array<int, array{
     *     tour_en_cours: array{id: string, debut: string, fin: string, pharmacies: int}|null,
     *     prochain_tour: array{id: string, debut: string, fin: string}|null,
     *     tours_non_publies: int
     * }> indexé par id interne de ville, dates en ISO UTC « Z »
     */
    public function toursParVille(array $villeIds, CarbonImmutable $maintenant): array;
}
