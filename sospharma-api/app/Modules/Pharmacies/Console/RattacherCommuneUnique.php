<?php

declare(strict_types=1);

namespace App\Modules\Pharmacies\Console;

use App\Modules\Pharmacies\Models\Pharmacie;
use App\Modules\Territoire\Enums\TypeZone;
use App\Modules\Territoire\Models\Zone;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Range dans la commune de leur ville les pharmacies qui n'en ont pas, quand la ville n'a qu'une commune
 * (villes de l'intérieur, décision 69) : sans commune, l'app ne les montre nulle part.
 * Une ville découpée en plusieurs communes (Abidjan) n'est pas touchée : la commune s'y déduit de la position.
 * Idempotente : une pharmacie qui a déjà une commune ne change pas.
 */
class RattacherCommuneUnique extends Command
{
    protected $signature = 'pharmacies:rattacher-commune-unique
        {--simulation : Compte ce qui serait fait, sans rien écrire}';

    protected $description = 'Range les pharmacies sans commune dans la commune unique de leur ville.';

    public function handle(): int
    {
        $simulation = (bool) $this->option('simulation');

        $communes = Zone::query()
            ->where('type', TypeZone::Commune->value)
            ->where('actif', true)
            ->with('ville:id,nom')
            ->get(['id', 'ville_id', 'nom'])
            ->groupBy('ville_id')
            ->filter(fn ($communes): bool => $communes->count() === 1)
            ->map->first();

        $lignes = [];
        $total = 0;
        DB::transaction(function () use ($communes, $simulation, &$lignes, &$total): void {
            foreach ($communes as $villeId => $commune) {
                $sansCommune = Pharmacie::query()->where('ville_id', $villeId)->whereNull('zone_id');
                $nombre = $simulation ? $sansCommune->count() : $sansCommune->update(['zone_id' => $commune->id]);
                if ($nombre > 0) {
                    $lignes[] = [$commune->ville->nom, $commune->nom, $nombre];
                    $total += $nombre;
                }
            }
        });

        if (! $simulation && $total > 0) {
            Log::info('Pharmacies rangées dans la commune unique de leur ville', [
                'pharmacies' => $total,
                'villes' => array_map(fn (array $l): string => $l[0], $lignes),
            ]);
        }

        $this->line(sprintf('%d pharmacie(s) sans commune dans %d ville(s) à commune unique%s.', $total, count($lignes), $simulation ? ' (simulation : rien n\'est écrit)' : ''));
        if ($lignes !== []) {
            $this->table(['Ville', 'Commune', 'Pharmacies'], $lignes);
        }

        return self::SUCCESS;
    }
}
