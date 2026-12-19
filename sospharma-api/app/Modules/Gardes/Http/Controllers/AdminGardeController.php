<?php

declare(strict_types=1);

namespace App\Modules\Gardes\Http\Controllers;

use App\Commun\Http\ApiResponse;
use App\Commun\Http\Requetes\ParametresListe;
use App\Commun\Securite\CompteAvecRole;
use App\Commun\Support\Dates;
use App\Http\Controllers\Controller;
use App\Modules\Gardes\Http\Resources\GardeAdminResource;
use App\Modules\Gardes\Models\TourGarde;
use App\Modules\Gardes\Services\GardesDeLaPeriode;
use App\Modules\Territoire\Models\Ville;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

class AdminGardeController extends Controller
{
    /**
     * Pharmacies de garde à un instant (maintenant par défaut), triées par ville, commune puis nom.
     * `meta.compteurs` donne, pour la ville et la recherche choisies, le nombre de chaque filtre d'état
     * et le nombre par commune ; `meta.precedent` la ville et la commune de la fin de la page d'avant.
     */
    public function index(Request $request, GardesDeLaPeriode $gardes): JsonResponse
    {
        Gate::authorize('viewAny', TourGarde::class);
        $valide = $request->validate(['instant' => ['sometimes', 'date']]);
        $p = ParametresListe::depuis($request, ['ville', 'etat'], rechercheAutorisee: true);
        $etat = $p->filtreParmi('etat', GardesDeLaPeriode::ETATS);
        /** @var CompteAvecRole $compte */
        $compte = $request->user();

        // Un éditeur de ville ne voit que la sienne, quel que soit le filtre envoyé.
        $villeId = $compte->estAdmin()
            ? ($p->filtre('ville') !== null ? (int) Ville::query()->where('id_public', $p->filtre('ville'))->value('id') : null)
            : $compte->villeId();

        $instant = isset($valide['instant']) ? CarbonImmutable::parse($valide['instant']) : Dates::maintenant();
        ['page' => $page, 'compteurs' => $compteurs, 'precedent' => $precedent] = $gardes->lister($instant, $villeId, $p->q, $etat, $p->page, $p->parPage);

        return ApiResponse::ok(GardeAdminResource::collection($page->getCollection()), [
            'pagination' => [
                'page' => $page->currentPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
                'last_page' => $page->lastPage(),
            ],
            'instant' => Dates::iso($instant),
            'compteurs' => $compteurs,
            'precedent' => $precedent,
        ]);
    }
}
