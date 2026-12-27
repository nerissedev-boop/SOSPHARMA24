<?php

declare(strict_types=1);

namespace App\Modules\Releves\Http\Resources;

use App\Commun\Support\Dates;
use App\Modules\Releves\Models\Releve;
use App\Modules\Releves\Services\ReceptionPropositions;
use Illuminate\Http\Request;

/**
 * Relevé dans la file de validation. Le détail ajoute la pharmacie concernée, la comparaison
 * avant / après et les doublons possibles (avecDetail()).
 *
 * @mixin Releve
 */
class ReleveAdminResource extends ReleveResource
{
    /** @var array{pharmacie: array<string, mixed>|null, comparaison: list<array<string, mixed>>, doublons: list<array<string, mixed>>, autres_en_attente: list<array<string, mixed>>}|null */
    private ?array $detail = null;

    /** @param array{pharmacie: array<string, mixed>|null, comparaison: list<array<string, mixed>>, doublons: list<array<string, mixed>>, autres_en_attente: list<array<string, mixed>>} $detail */
    public function avecDetail(array $detail): static
    {
        $this->detail = $detail;

        return $this;
    }

    public function toArray(Request $request): array
    {
        $donnees = parent::toArray($request) + [
            'origine' => $this->origine->value,
            'agent' => $this->relationLoaded('agent') && $this->agent !== null ? ['id' => $this->agent->id_public, 'nom' => $this->agent->nom] : null,
            // Proposition d'usager : fiabilité de l'appareil (aucune donnée personnelle).
            // Pharmacies proches que l'usager a vues et écartées avant l'envoi : un doublon reste possible si elles y figurent.
            'doublons_ecartes' => $this->doublons_ecartes ?? [],
            'appareil' => $this->estPublic() && $this->appareil_id !== null ? ReceptionPropositions::fiabilite($this->appareil_id) : null,
            'corrections' => $this->corrections,
            'pharmacie_nom' => $this->resource->getAttribute('pharmacie_nom'),
            'ecart_fiche_m' => $this->ecart_fiche_m,
            'position_simulee' => $this->position_simulee,
            'champs_ecartes' => $this->champs_ecartes ?? [],
            'alertes' => $this->alertes(),
            'donnees_effacees_le' => Dates::iso($this->donnees_effacees_le),
            'traite_par' => $this->relationLoaded('traitePar') && $this->traitePar !== null
                ? ['id' => $this->traitePar->id_public, 'nom' => $this->traitePar->nom] : null,
        ];
        unset($donnees['identifiant']);

        return $this->detail !== null ? $donnees + $this->detail : $donnees;
    }

    /** @return list<string> ce que l'équipe doit regarder avant de valider */
    private function alertes(): array
    {
        return array_keys(array_filter([
            'photo_loin' => $this->ecart_fiche_m > ReceptionPropositions::ECART_FICHE_ALERTE_M,
            'position_fiche_absente' => $this->estMiseAJourUsager() && $this->ecart_fiche_m === null && ! $this->estEfface(),
            'hors_zone' => $this->resource->getAttribute('hors_zone') === true,
            'position_simulee' => $this->position_simulee === true,
            'autres_en_attente' => ($this->detail['autres_en_attente'] ?? []) !== [],
        ]));
    }
}
