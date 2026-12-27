<?php

declare(strict_types=1);

namespace App\Modules\Releves\Console;

use App\Modules\Releves\Enums\OrigineReleve;
use App\Modules\Releves\Enums\StatutReleve;
use App\Modules\Releves\Models\Releve;
use App\Modules\Releves\Services\PhotosReleves;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Promesse de la page Confidentialité (décision 78) : 12 mois après la décision de l'équipe, la photo d'origine
 * et la position d'un envoi d'usager sont effacées. Restent la ligne du relevé (fiabilité de l'appareil,
 * « Mes propositions ») et la fiche de la pharmacie, photo publique comprise.
 * Jamais les relevés des agents, ni un envoi pas encore traité.
 */
class EffacerDonneesUsagers extends Command
{
    public const CONSERVATION_MOIS = 12;

    protected $signature = 'releves:effacer-donnees-usagers
        {--simulation : Compte ce qui serait effacé, sans rien effacer}';

    protected $description = 'Efface la photo d\'origine et la position des envois d\'usagers traités il y a plus de 12 mois.';

    public function handle(PhotosReleves $photos): int
    {
        $requete = Releve::query()
            ->where('origine', OrigineReleve::Public->value)
            ->whereIn('statut', [StatutReleve::Valide->value, StatutReleve::Rejete->value])
            ->where('traite_le', '<', now()->subMonths(self::CONSERVATION_MOIS))
            ->whereNull('donnees_effacees_le');

        if ($this->option('simulation')) {
            $this->line("{$requete->count()} envoi(s) d'usagers à effacer (simulation : rien n'est effacé).");

            return self::SUCCESS;
        }

        $effaces = 0;
        $echecs = 0;
        $requete->chunkById(200, function ($lot) use ($photos, &$effaces, &$echecs): void {
            foreach ($lot as $releve) {
                // Le fichier d'abord : s'il résiste, le relevé reste à traiter et le passage suivant réessaie.
                if (! $photos->effacerOriginaux($releve)) {
                    $echecs++;

                    continue;
                }
                DB::transaction(function () use ($releve): void {
                    $releve->photos()->delete();
                    $releve->update([
                        'latitude' => null, 'longitude' => null, 'precision_m' => null,
                        'ajustement_m' => null, 'ecart_fiche_m' => null, 'position_simulee' => null,
                        'donnees_effacees_le' => now(),
                    ]);
                });
                $effaces++;
            }
        });

        Log::info('Envois d\'usagers effacés', ['releves' => $effaces, 'echecs' => $echecs, 'conservation_mois' => self::CONSERVATION_MOIS]);
        $this->line("{$effaces} envoi(s) d'usagers effacé(s), {$echecs} échec(s).");

        return $echecs === 0 ? self::SUCCESS : self::FAILURE;
    }
}
