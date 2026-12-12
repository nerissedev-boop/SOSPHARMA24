<?php

declare(strict_types=1);

namespace App\Modules\Gardes\Http\Requests;

/**
 * Import de la liste de garde, de l'une des deux sources :
 *  - `texte` collé (toutes villes, décisions par rang) : règles de ListeGardeRequest ;
 *  - `fichier` CSV au format de l'import des pharmacies, pour une `ville` : la période est obligatoire,
 *    `exclure` retire des lignes de l'aperçu, comme pour l'import des pharmacies.
 */
class ImporterListeGardeRequest extends ListeGardeRequest
{
    public function rules(): array
    {
        if (! $this->parFichier()) {
            return parent::rules();
        }

        return [
            'fichier' => ['required', 'file', 'max:5120', 'mimetypes:text/csv,text/plain,application/csv,application/vnd.ms-excel'],
            'ville' => ['required', 'string', 'exists:villes,id_public'],
            'premier_jour' => ['required', 'date_format:Y-m-d'],
            'dernier_jour' => ['required', 'date_format:Y-m-d', 'after_or_equal:premier_jour'],
            'simulation' => ['sometimes', 'boolean'],
            'exclure' => ['sometimes', 'array', 'max:5000'],
            'exclure.*' => ['integer', 'min:2'],
            // Une seule source à la fois ; un tableur vise une seule ville, sans décisions par rang.
            'texte' => ['prohibited'],
            'decisions' => ['prohibited'],
            'annuaire_seulement' => ['prohibited'],
        ];
    }

    public function parFichier(): bool
    {
        return $this->exists('fichier') || $this->hasFile('fichier');
    }
}
