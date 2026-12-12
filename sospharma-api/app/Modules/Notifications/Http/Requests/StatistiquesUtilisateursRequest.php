<?php

declare(strict_types=1);

namespace App\Modules\Notifications\Http\Requests;

use App\Commun\Http\Requetes\RequeteApi;
use App\Modules\Notifications\Services\ActiviteAppareils;
use App\Modules\Notifications\Services\StatistiquesUtilisateurs;
use Carbon\CarbonImmutable;
use Illuminate\Validation\Validator;

/** GET /admin/statistiques/utilisateurs : période (au plus 400 jours, la durée de conservation), ville, regroupement. */
class StatistiquesUtilisateursRequest extends RequeteApi
{
    public function rules(): array
    {
        return [
            'du' => ['sometimes', 'date_format:Y-m-d'],
            'au' => ['sometimes', 'date_format:Y-m-d'],
            'ville' => ['sometimes', 'string', 'exists:villes,id_public'],
            'regroupement' => ['sometimes', 'in:'.implode(',', StatistiquesUtilisateurs::REGROUPEMENTS)],
        ];
    }

    public function after(): array
    {
        return [function (Validator $validator): void {
            if ($validator->errors()->hasAny(['du', 'au'])) {
                return;
            }
            [$du, $au] = $this->periode();
            if ($du->greaterThan($au)) {
                $validator->errors()->add('du', 'La date de début doit précéder la date de fin.');
            } elseif ($du->diffInDays($au) > ActiviteAppareils::CONSERVATION_JOURS) {
                $validator->errors()->add('du', 'Choisissez une période de '.ActiviteAppareils::CONSERVATION_JOURS.' jours au plus.');
            }
        }];
    }

    /**
     * Par défaut, les 30 derniers jours ; avec `au` seul, les 30 jours qui finissent à `au`.
     *
     * @return array{0: CarbonImmutable, 1: CarbonImmutable}
     */
    public function periode(): array
    {
        $au = $this->filled('au') ? CarbonImmutable::createFromFormat('!Y-m-d', (string) $this->input('au')) : CarbonImmutable::today();
        $du = $this->filled('du') ? CarbonImmutable::createFromFormat('!Y-m-d', (string) $this->input('du')) : $au->subDays(29);

        return [$du, $au];
    }

    public function regroupement(): string
    {
        return (string) $this->input('regroupement', StatistiquesUtilisateurs::PAR_JOUR);
    }
}
