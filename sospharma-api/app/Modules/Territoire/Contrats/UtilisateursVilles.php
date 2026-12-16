<?php

declare(strict_types=1);

namespace App\Modules\Territoire\Contrats;

use Carbon\CarbonImmutable;

/**
 * Téléphones qui suivent chaque ville (installations, actifs sur 7 et 30 jours finissant à $jour).
 * Fourni par le module Notifications, propriétaire des appareils.
 */
interface UtilisateursVilles
{
    /**
     * @param  list<int>  $villeIds
     * @return array<int, array{installations: int, actifs_7_jours: int, actifs_30_jours: int}> indexé par id interne de ville
     */
    public function utilisateursParVille(array $villeIds, CarbonImmutable $jour): array;
}
