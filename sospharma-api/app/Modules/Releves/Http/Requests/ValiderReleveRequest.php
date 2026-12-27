<?php

declare(strict_types=1);

namespace App\Modules\Releves\Http\Requests;

use Illuminate\Validation\Rule;

/**
 * POST /admin/releves/{id}/valider : « corrections » facultatives, au format des champs proposés,
 * appliquées par l'équipe avant la création ou la mise à jour de la fiche.
 * « fusionner_avec » (ph_…) : le relevé devient une mise à jour de cette pharmacie (doublon d'une proposition).
 * « ecarter » : ce que l'équipe ne retient pas d'une mise à jour ; la fiche garde sa valeur.
 */
class ValiderReleveRequest extends EnregistrerReleveRequest
{
    public const ECARTABLES = ['position', 'facade', 'nom', 'adresse', 'quartier', 'telephone', 'whatsapp', 'h24', 'services', 'horaires', 'assurances'];

    public function rules(): array
    {
        $regles = [];
        foreach (parent::rules() as $cle => $regle) {
            if (str_starts_with($cle, 'champs.')) {
                $regles['corrections.'.substr($cle, 7)] = $regle;
            }
        }

        return [
            'corrections' => ['sometimes', 'array'],
            'fusionner_avec' => ['sometimes', 'nullable', 'string', 'regex:/^ph_[a-z0-9]+$/'],
            'ecarter' => ['sometimes', 'array'],
            'ecarter.*' => ['string', 'distinct', Rule::in(self::ECARTABLES)],
        ] + $regles;
    }

    public function messages(): array
    {
        return [];
    }
}
