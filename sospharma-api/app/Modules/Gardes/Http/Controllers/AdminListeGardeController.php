<?php

declare(strict_types=1);

namespace App\Modules\Gardes\Http\Controllers;

use App\Commun\Http\ApiResponse;
use App\Http\Controllers\Controller;
use App\Modules\Gardes\Http\Requests\ImporterListeGardeRequest;
use App\Modules\Gardes\Http\Requests\ListeGardeRequest;
use App\Modules\Gardes\Services\ImportListeGarde;
use App\Modules\Gardes\Services\ImportListeGardeCsv;
use App\Modules\Gardes\Services\PharmacieRapprochee;
use App\Modules\Gardes\Services\RapprochementListeGarde;
use App\Modules\Territoire\Models\Ville;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;

/**
 * Liste de garde officielle : texte collé (toutes villes, analyse pour l'écran de relecture puis import avec décisions)
 * ou tableur d'une ville (import avec `simulation` pour l'aperçu, comme l'import des pharmacies). Brouillons dans les deux cas.
 * Tableur sans ville : liste de l'intérieur, chaque ligne rattachée à la ville de sa colonne commune.
 */
class AdminListeGardeController extends Controller
{
    public function analyser(ListeGardeRequest $request, RapprochementListeGarde $rapprochement): JsonResponse
    {
        [$liste, $resultats] = $rapprochement->analyser($request->validated('texte'));

        return ApiResponse::ok([
            'premier_jour' => $liste->premierJour?->toDateString(),
            'dernier_jour' => $liste->dernierJour?->toDateString(),
            'pharmacies' => array_map(
                fn (int $rang, PharmacieRapprochee $r): array => ['rang' => $rang] + $r->versTableau(),
                array_keys($resultats),
                $resultats,
            ),
        ]);
    }

    public function importer(ImporterListeGardeRequest $request, ImportListeGarde $import, ImportListeGardeCsv $importCsv): JsonResponse
    {
        $jour = fn (?string $date): ?CarbonImmutable => $date !== null ? CarbonImmutable::createFromFormat('!Y-m-d', $date) ?: null : null;
        $simulation = $request->boolean('simulation');

        if ($request->parFichier() && ! $request->filled('ville')) {
            $bilan = $importCsv->importerPlusieursVilles(
                $request->file('fichier'),
                $jour($request->validated('premier_jour')),
                $jour($request->validated('dernier_jour')),
                $request->compte(),
                $simulation,
                array_map('intval', (array) $request->validated('exclure', [])),
                array_column((array) $request->validated('remplacer_villes', []), 'par', 'de'),
            );

            return $simulation ? ApiResponse::ok($bilan) : ApiResponse::created($bilan);
        }

        if ($request->parFichier()) {
            $bilan = $importCsv->importer(
                Ville::query()->where('id_public', $request->validated('ville'))->firstOrFail(),
                $request->file('fichier'),
                $jour($request->validated('premier_jour')),
                $jour($request->validated('dernier_jour')),
                $request->compte(),
                $simulation,
                array_map('intval', (array) $request->validated('exclure', [])),
            );

            return $simulation ? ApiResponse::ok($bilan) : ApiResponse::created($bilan);
        }

        $bilan = $import->importer(
            $request->validated('texte'),
            $request->decisions(),
            $request->compte(),
            $jour($request->validated('premier_jour')),
            $jour($request->validated('dernier_jour')),
            $simulation,
            $request->boolean('annuaire_seulement'),
        );

        return $simulation ? ApiResponse::ok($bilan) : ApiResponse::created($bilan);
    }
}
