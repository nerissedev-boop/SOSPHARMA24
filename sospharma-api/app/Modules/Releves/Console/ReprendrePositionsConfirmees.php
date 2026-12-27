<?php

declare(strict_types=1);

namespace App\Modules\Releves\Console;

use App\Commun\Geo\Distance;
use App\Modules\Pharmacies\Contrats\EditionFichesPharmacies;
use App\Modules\Releves\Enums\StatutReleve;
use App\Modules\Releves\Models\Releve;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/**
 * Reprise de l'existant pour `pharmacies.position_confirmee_le` (décision 65).
 * Une migration du module Pharmacies ne peut pas lire les relevés (Relevés est au-dessus) :
 * la reprise passe donc par ce module, qui écrit par le contrat EditionFichesPharmacies.
 * Idempotente : une position déjà confirmée n'est jamais modifiée.
 */
class ReprendrePositionsConfirmees extends Command
{
    /** Au-delà, la fiche a été déplacée depuis le relevé (import, saisie) : sa position n'est plus celle mesurée. */
    public const ECART_MAX_M = 30;

    protected $signature = 'pharmacies:reprendre-positions-confirmees
        {--simulation : Compte ce qui serait fait, sans rien écrire}';

    protected $description = 'Date les positions mesurées sur place par un relevé validé (à moins de 30 m de la position actuelle).';

    public function handle(EditionFichesPharmacies $fiches): int
    {
        $simulation = (bool) $this->option('simulation');
        $bilan = ['confirmees' => 0, 'deja_confirmees' => 0, 'sans_position' => 0, 'deplacees' => 0];

        // Relevés validés, du plus récent au plus ancien : le premier à moins de 30 m donne la date.
        $parPharmacie = Releve::query()
            ->where('statut', StatutReleve::Valide)
            ->whereNotNull('pharmacie_id')
            ->whereNotNull('traite_le')
            ->whereNotNull('latitude')
            ->orderByDesc('traite_le')
            ->get(['id', 'pharmacie_id', 'latitude', 'longitude', 'champs_ecartes', 'traite_le'])
            // Une position écartée par l'équipe ne confirme rien.
            ->reject(fn (Releve $r): bool => in_array('position', $r->champs_ecartes ?? [], true))
            ->groupBy('pharmacie_id');

        foreach ($parPharmacie as $pharmacieId => $releves) {
            $fiche = $fiches->parId((int) $pharmacieId);
            if ($fiche === null || $fiche->latitude === null || $fiche->longitude === null) {
                $bilan['sans_position']++;

                continue;
            }
            if ($fiche->positionConfirmeeLe !== null) {
                $bilan['deja_confirmees']++;

                continue;
            }

            $mesure = $releves->first(fn (Releve $r): bool => Distance::haversine($r->lat(), $r->lng(), $fiche->latitude, $fiche->longitude) <= self::ECART_MAX_M);
            if ($mesure === null) {
                $bilan['deplacees']++;

                continue;
            }

            if ($simulation || $fiches->confirmerPosition($fiche->id, $mesure->traite_le)) {
                $bilan['confirmees']++;
            }
        }

        if (! $simulation) {
            Log::info('Positions confirmées reprises des relevés validés', $bilan);
        }

        $this->line(sprintf('%d pharmacie(s) avec un relevé validé%s.', $parPharmacie->count(), $simulation ? ' (simulation : rien n\'est écrit)' : ''));
        $this->table(['Résultat', 'Nombre'], [
            ['Positions confirmées (date du relevé)', $bilan['confirmees']],
            ['Déjà confirmées, laissées telles quelles', $bilan['deja_confirmees']],
            ['Déplacées depuis le relevé (plus de '.self::ECART_MAX_M.' m) : approximatives', $bilan['deplacees']],
            ['Sans position (ou fiche supprimée)', $bilan['sans_position']],
        ]);

        return self::SUCCESS;
    }
}
