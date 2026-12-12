<?php

declare(strict_types=1);

namespace App\Modules\Gardes\Services;

use App\Commun\Securite\CompteAvecRole;
use App\Modules\Pharmacies\Models\Pharmacie;
use App\Modules\Pharmacies\Services\ImportPharmacies;
use App\Modules\Territoire\Models\Ville;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Liste de garde reçue en tableur, au format de l'import des pharmacies (le même fichier passe dans les deux écrans) :
 * chaque ligne est reconnue comme dans l'import des pharmacies, en mode « liste de garde » (la fiche reconnue n'est
 * que complétée), puis toutes les pharmacies reconnues ou créées forment le brouillon de la ville pour la période.
 * Les lignes ambiguës, en erreur ou retirées ne sont ni appliquées ni mises de garde.
 */
final class ImportListeGardeCsv
{
    /** Lignes qui mettent une pharmacie de garde. */
    private const RETENUES = [ImportPharmacies::CREER, ImportPharmacies::METTRE_A_JOUR, ImportPharmacies::INCHANGEE];

    public function __construct(
        private readonly ImportPharmacies $annuaire,
        private readonly BrouillonListeGarde $brouillons,
    ) {}

    /**
     * @param  list<int>  $exclure  numéros de ligne retirés dans l'aperçu
     * @return array<string, mixed> bilan de l'import des pharmacies, plus premier_jour, dernier_jour et tour
     */
    public function importer(
        Ville $ville,
        UploadedFile $fichier,
        CarbonImmutable $premierJour,
        CarbonImmutable $dernierJour,
        ?CompteAvecRole $auteur,
        bool $simulation = false,
        array $exclure = [],
    ): array {
        if ($simulation) {
            $bilan = $this->annuaire->importer($ville, $fichier, true, $exclure, listeGarde: true);

            return $this->bilan($bilan, $premierJour, $dernierJour, $this->brouillons->apercu($ville->id, count($this->retenues($bilan)), $premierJour, $dernierJour));
        }

        $bilan = DB::transaction(function () use ($ville, $fichier, $exclure, $premierJour, $dernierJour, $auteur): array {
            $bilan = $this->annuaire->importer($ville, $fichier, false, $exclure, listeGarde: true);
            $ids = Pharmacie::query()->whereIn('id_public', $this->retenues($bilan))->pluck('id')->all();

            return $this->bilan($bilan, $premierJour, $dernierJour, $this->brouillons->remplir($ville->id, $ids, $premierJour, $dernierJour, $auteur));
        });

        Log::info('Liste de garde importée depuis un tableur', [
            'ville' => $ville->id_public,
            'tour' => $bilan['tour']['tour'],
            'etat' => $bilan['tour']['etat'],
            'gardes' => $bilan['tour']['gardes'],
            'creees' => $bilan['creees'],
            'ambigues' => $bilan['ambigues'],
            'erreurs' => $bilan['erreurs'],
            'compte_id' => $auteur?->idInterne(),
        ]);

        return $bilan;
    }

    /**
     * @param  array<string, mixed>  $bilan
     * @return list<string> identifiants publics des pharmacies à mettre de garde
     */
    private function retenues(array $bilan): array
    {
        return collect($bilan['lignes'])
            ->filter(fn (array $l): bool => in_array($l['action'], self::RETENUES, true))
            // En simulation, une fiche à créer n'a pas encore d'identifiant : on la compte sans le connaître.
            ->map(fn (array $l): string => $l['pharmacie']['id'] ?? 'ligne-'.$l['ligne'])
            ->values()
            ->all();
    }

    /**
     * @param  array<string, mixed>  $bilan
     * @param  array<string, mixed>  $tour
     * @return array<string, mixed>
     */
    private function bilan(array $bilan, CarbonImmutable $premierJour, CarbonImmutable $dernierJour, array $tour): array
    {
        $lignes = $bilan['lignes'];
        unset($bilan['lignes']);

        return $bilan + [
            'premier_jour' => $premierJour->toDateString(),
            'dernier_jour' => $dernierJour->toDateString(),
            'tour' => $tour,
            'lignes' => $lignes,
        ];
    }
}
