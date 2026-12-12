<?php

declare(strict_types=1);

namespace App\Modules\Notifications\Http\Controllers;

use App\Commun\Http\ApiResponse;
use App\Http\Controllers\Controller;
use App\Modules\Notifications\Http\Requests\StatistiquesUtilisateursRequest;
use App\Modules\Notifications\Services\StatistiquesUtilisateurs;
use App\Modules\Territoire\Models\Ville;
use Illuminate\Http\JsonResponse;

class AdminStatistiqueController extends Controller
{
    /** Installations et téléphones actifs, comptés sans rien savoir de leurs utilisateurs (décision 66). */
    public function utilisateurs(StatistiquesUtilisateursRequest $request, StatistiquesUtilisateurs $statistiques): JsonResponse
    {
        [$du, $au] = $request->periode();
        $villeId = $request->filled('ville')
            ? Ville::query()->where('id_public', $request->validated('ville'))->value('id')
            : null;

        return ApiResponse::ok($statistiques->calculer($du, $au, $request->regroupement(), $villeId));
    }
}
