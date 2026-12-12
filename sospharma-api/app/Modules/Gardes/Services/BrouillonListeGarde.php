<?php

declare(strict_types=1);

namespace App\Modules\Gardes\Services;

use App\Commun\Securite\CompteAvecRole;
use App\Commun\Support\Dates;
use App\Modules\Gardes\Enums\StatutTour;
use App\Modules\Gardes\Models\Garde;
use App\Modules\Gardes\Models\TourGarde;
use App\Modules\Territoire\Models\Ville;
use App\Modules\Territoire\Services\ConfigurationPays;
use Carbon\CarbonImmutable;

/**
 * Brouillon de tour d'une ville tiré de la liste de garde (texte collé ou tableur) : du premier jour 08:00
 * au lendemain du dernier jour 08:00, heure locale. Le brouillon de la même ville et de la même période est
 * remplacé ; un tour déjà publié n'est jamais touché.
 */
final class BrouillonListeGarde
{
    /** Relève comme le tour de démonstration : du samedi 08:00 au samedi suivant 08:00, heure locale. */
    public const HEURE_RELEVE = 8;

    public function __construct(private readonly ConfigurationPays $configuration) {}

    /**
     * @param  list<int>  $pharmacies
     * @return array{ville: string, tour: string|null, etat: string, gardes: int, debut: string, fin: string}
     */
    public function remplir(int $villeId, array $pharmacies, CarbonImmutable $premierJour, CarbonImmutable $dernierJour, ?CompteAvecRole $auteur): array
    {
        [$debut, $fin] = $this->periode($villeId, $premierJour, $dernierJour);
        $tour = $this->existant($villeId, $debut, $fin);
        $resultat = ['ville' => (string) Ville::query()->whereKey($villeId)->value('nom'), 'debut' => Dates::iso($debut), 'fin' => Dates::iso($fin)];

        if ($tour !== null && ! $tour->estBrouillon()) {
            return ['tour' => $tour->id_public, 'etat' => 'deja_publie', 'gardes' => 0] + $resultat;
        }

        $etat = $tour !== null ? 'remplace' : 'cree';
        if ($tour !== null) {
            $tour->gardes()->delete();
        } else {
            $tour = TourGarde::query()->create([
                'ville_id' => $villeId,
                'debut' => $debut,
                'fin' => $fin,
                'statut' => StatutTour::Brouillon,
                'saisi_par' => $auteur?->idInterne(),
            ]);
        }
        foreach ($pharmacies as $pharmacieId) {
            Garde::query()->create(['tour_garde_id' => $tour->id, 'pharmacie_id' => $pharmacieId, 'debut' => $debut, 'fin' => $fin]);
        }

        return ['tour' => $tour->id_public, 'etat' => $etat, 'gardes' => count($pharmacies)] + $resultat;
    }

    /**
     * Ce que remplir() ferait, sans rien écrire : `tour` est l'identifiant du brouillon remplacé (null s'il est à créer).
     *
     * @return array{ville: string, tour: string|null, etat: string, gardes: int, debut: string, fin: string}
     */
    public function apercu(int $villeId, int $gardes, CarbonImmutable $premierJour, CarbonImmutable $dernierJour): array
    {
        [$debut, $fin] = $this->periode($villeId, $premierJour, $dernierJour);
        $tour = $this->existant($villeId, $debut, $fin);
        $etat = match (true) {
            $tour === null => 'cree',
            $tour->estBrouillon() => 'remplace',
            default => 'deja_publie',
        };

        return [
            'ville' => (string) Ville::query()->whereKey($villeId)->value('nom'),
            'tour' => $tour?->id_public,
            'etat' => $etat,
            'gardes' => $etat === 'deja_publie' ? 0 : $gardes,
            'debut' => Dates::iso($debut),
            'fin' => Dates::iso($fin),
        ];
    }

    /** @return array{0: CarbonImmutable, 1: CarbonImmutable} début et fin du tour, en UTC */
    private function periode(int $villeId, CarbonImmutable $premierJour, CarbonImmutable $dernierJour): array
    {
        $fuseau = $this->configuration->fuseauDeVille($villeId);

        return [
            CarbonImmutable::create($premierJour->year, $premierJour->month, $premierJour->day, self::HEURE_RELEVE, 0, 0, $fuseau)->utc(),
            CarbonImmutable::create($dernierJour->year, $dernierJour->month, $dernierJour->day, self::HEURE_RELEVE, 0, 0, $fuseau)->addDay()->utc(),
        ];
    }

    private function existant(int $villeId, CarbonImmutable $debut, CarbonImmutable $fin): ?TourGarde
    {
        return TourGarde::query()->where('ville_id', $villeId)->where('actif', true)->where('debut', $debut)->where('fin', $fin)->first();
    }
}
