<?php

declare(strict_types=1);

namespace App\Modules\Notifications\Console;

use App\Modules\Notifications\Services\ActiviteAppareils;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

class PurgerActiviteAppareils extends Command
{
    protected $signature = 'notifications:purger-activite';

    protected $description = 'Supprime les jours d\'utilisation des appareils de plus de '.ActiviteAppareils::CONSERVATION_JOURS.' jours.';

    public function handle(ActiviteAppareils $activite): int
    {
        $supprimees = $activite->purger();
        Log::info('Activité des appareils purgée', ['lignes' => $supprimees, 'conservation_jours' => ActiviteAppareils::CONSERVATION_JOURS]);
        $this->line("{$supprimees} ligne(s) d'activité supprimée(s).");

        return self::SUCCESS;
    }
}
