<?php

declare(strict_types=1);

namespace App\Modules\Notifications\Services;

use App\Modules\Notifications\Models\Appareil;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * « Cet appareil a utilisé l'app ce jour-là », et rien d'autre (décision 66).
 * Jour en UTC, qui est aussi l'heure d'Abidjan.
 */
final class ActiviteAppareils
{
    public const CONSERVATION_JOURS = 400;

    /**
     * Au plus deux écritures par appareil et par jour (la date d'activité, puis la ligne du jour) ;
     * aucune quand l'appareil a déjà été vu aujourd'hui. Un échec n'arrête jamais la requête.
     */
    public function noter(Appareil $appareil): void
    {
        $maintenant = now();
        if ($appareil->derniere_activite_le?->isSameDay($maintenant)) {
            return;
        }

        try {
            // La ligne du jour d'abord : si elle échoue, la date reste ancienne et la requête suivante réessaie.
            DB::table('activite_appareils')->insertOrIgnore(['appareil_id' => $appareil->id, 'jour' => $maintenant->toDateString()]);
            // Par la requête de base : modifie_le de l'appareil reste celui de ses préférences.
            Appareil::query()->whereKey($appareil->id)->toBase()->update(['derniere_activite_le' => $maintenant]);
            $appareil->derniere_activite_le = $maintenant;
            $appareil->syncOriginalAttribute('derniere_activite_le');
        } catch (Throwable $e) {
            Log::warning('Activité de l\'appareil non enregistrée', ['appareil' => $appareil->id_public, 'erreur' => $e->getMessage()]);
        }
    }

    /** @return int lignes supprimées */
    public function purger(): int
    {
        return DB::table('activite_appareils')
            ->where('jour', '<', now()->subDays(self::CONSERVATION_JOURS)->toDateString())
            ->delete();
    }
}
