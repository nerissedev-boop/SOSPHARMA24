<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Commun\Fichiers\PhotosFacadesPubliques;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Réduit les photos de façade mises en ligne avant la décision 76 et crée leur vignette.
 * À relancer sans risque : une photo qui a déjà sa vignette est passée. Hors des modules, comme
 * donnees:retirer-test, car le chemin est aussi noté dans les photos des relevés.
 */
class ReduirePhotosFacades extends Command
{
    protected $signature = 'photos:reduire {--simulation : Compte les photos à réduire, sans rien écrire}';

    protected $description = 'Réduit les photos de façade déjà en ligne et crée leur vignette.';

    public function handle(PhotosFacadesPubliques $photos): int
    {
        $aReduire = DB::table('pharmacies')->whereNotNull('photo_facade')->orderBy('id')->get(['id', 'id_public', 'nom', 'photo_facade'])
            ->filter(fn (object $p): bool => PhotosFacadesPubliques::vignette($p->photo_facade) === null);

        if ($this->option('simulation')) {
            $this->line($aReduire->count().' photo(s) à réduire (simulation : rien n\'est écrit).');

            return self::SUCCESS;
        }

        $reduites = 0;
        $echecs = 0;
        foreach ($aReduire as $p) {
            try {
                $contenu = Storage::disk(PhotosFacadesPubliques::DISQUE)->get($p->photo_facade);
                if ($contenu === null) {
                    throw new \RuntimeException('fichier introuvable');
                }
                $nouveau = $photos->enregistrer($contenu, pathinfo($p->photo_facade, PATHINFO_EXTENSION), $p->id_public);
                if (PhotosFacadesPubliques::vignette($nouveau) === null) {
                    $photos->supprimer($nouveau);
                    throw new \RuntimeException('réduction impossible sur ce serveur');
                }
            } catch (Throwable $e) {
                $echecs++;
                $this->warn("{$p->nom} ({$p->id_public}) : {$e->getMessage()}.");

                continue;
            }

            // Si l'équipe a changé la photo entre-temps, la sienne gagne.
            $modifiee = DB::table('pharmacies')->where('id', $p->id)->where('photo_facade', $p->photo_facade)->update(['photo_facade' => $nouveau]);
            if ($modifiee === 0) {
                $photos->supprimer($nouveau);

                continue;
            }
            DB::table('releves_photos')->where('chemin_public', $p->photo_facade)->update(['chemin_public' => $nouveau]);
            $photos->supprimer($p->photo_facade);
            $reduites++;
        }

        Log::info('Photos de façade réduites', ['reduites' => $reduites, 'echecs' => $echecs]);
        $this->info("{$reduites} photo(s) réduite(s), {$echecs} échec(s).");

        return $echecs === 0 ? self::SUCCESS : self::FAILURE;
    }
}
