<?php

declare(strict_types=1);

namespace App\Modules\Gardes\Services;

use App\Modules\Gardes\Enums\StatutTour;
use App\Modules\Gardes\Models\Garde;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;

/**
 * Pharmacies de garde à un instant, toutes villes confondues (écran « De garde » du back-office) :
 * gardes des tours publiés qui couvrent l'instant, fiches actives, comme l'app les montre.
 */
final class GardesDeLaPeriode
{
    public const ETATS = ['non_confirmees', 'position_a_confirmer', 'un_numero'];

    /**
     * @return array{page: LengthAwarePaginator<int, Garde>, compteurs: array<string, int|array<string, int>>}
     */
    public function lister(CarbonImmutable $instant, ?int $villeId, ?string $recherche, ?string $etat, int $page, int $parPage): array
    {
        $base = $this->base($instant, $villeId, $recherche);

        $compteurs = [
            'toutes' => (clone $base)->count(),
            'villes' => (clone $base)->distinct()->count('tours_garde.ville_id'),
        ];
        // Nombre par ville (identifiant public), pour l'en-tête de chaque groupe de cartes.
        $compteurs['par_ville'] = $this->parVille(clone $base);
        foreach (self::ETATS as $cle) {
            $compteurs[$cle] = $this->appliquerEtat(clone $base, $cle)->count();
        }
        // Sous un filtre d'état, l'en-tête dit « 2 sur 3 » : il faut aussi le compte filtré.
        if ($etat !== null) {
            $compteurs['par_ville_filtre'] = $this->parVille($this->appliquerEtat(clone $base, $etat));
        }

        $requete = $etat !== null ? $this->appliquerEtat($base, $etat) : $base;
        $resultats = $requete
            ->select('gardes.*')
            ->with(['tour.ville', 'pharmacie.zone', 'pharmacie.telephones'])
            ->orderBy('villes.nom')
            ->orderBy('pharmacies.nom')
            ->orderBy('gardes.id')
            ->paginate($parPage, ['gardes.*'], 'page', $page);

        return ['page' => $resultats, 'compteurs' => $compteurs];
    }

    /**
     * @param  Builder<Garde>  $requete
     * @return array<string, int>
     */
    private function parVille(Builder $requete): array
    {
        return $requete->groupBy('villes.id_public')
            ->selectRaw('villes.id_public as ville, count(*) as nombre')->pluck('nombre', 'ville')
            ->map(fn ($n): int => (int) $n)->all();
    }

    /** @return Builder<Garde> */
    private function base(CarbonImmutable $instant, ?int $villeId, ?string $recherche): Builder
    {
        $moment = $instant->utc()->format('Y-m-d H:i:s');

        return Garde::query()
            ->join('tours_garde', 'tours_garde.id', '=', 'gardes.tour_garde_id')
            ->join('pharmacies', 'pharmacies.id', '=', 'gardes.pharmacie_id')
            ->join('villes', 'villes.id', '=', 'tours_garde.ville_id')
            ->where('tours_garde.statut', StatutTour::Publie->value)
            ->where('tours_garde.actif', true)
            ->where('pharmacies.actif', true)
            ->where('gardes.debut', '<=', $moment)
            ->where('gardes.fin', '>', $moment)
            ->when($villeId !== null, fn (Builder $r) => $r->where('tours_garde.ville_id', $villeId))
            ->when($recherche !== null, fn (Builder $r) => $this->rechercher($r, $recherche));
    }

    /**
     * Nom, adresse ou quartier ; un numéro se cherche par ses chiffres, avec ou sans espaces
     * (« 27 31 60 », « 0757 ») : enregistré en +225XXXXXXXXXX ou tel que saisi, espaces compris.
     *
     * @param  Builder<Garde>  $requete
     */
    private function rechercher(Builder $requete, string $recherche): void
    {
        $motif = '%'.addcslashes($recherche, '%_\\').'%';
        $chiffres = preg_replace('/\D/', '', $recherche) ?? '';

        $requete->where(function (Builder $r) use ($motif, $chiffres): void {
            $r->where('pharmacies.nom', 'like', $motif)
                ->orWhere('pharmacies.adresse', 'like', $motif)
                ->orWhere('pharmacies.quartier', 'like', $motif);
            if (strlen($chiffres) >= 4) {
                $r->orWhereExists(fn ($s) => $s->selectRaw('1')->from('telephones_pharmacie')
                    ->whereColumn('telephones_pharmacie.pharmacie_id', 'pharmacies.id')
                    ->whereRaw("replace(replace(telephones_pharmacie.numero, ' ', ''), '.', '') like ?", ['%'.$chiffres.'%']));
            }
        });
    }

    /**
     * @param  Builder<Garde>  $requete
     * @return Builder<Garde>
     */
    private function appliquerEtat(Builder $requete, string $etat): Builder
    {
        return match ($etat) {
            'non_confirmees' => $requete->whereNull('gardes.confirmee_le'),
            // Ni relevée sur place : position absente ou seulement approximative (OSM, import, saisie).
            'position_a_confirmer' => $requete->whereNull('pharmacies.position_confirmee_le'),
            'un_numero' => $requete->whereRaw('(select count(*) from telephones_pharmacie where telephones_pharmacie.pharmacie_id = pharmacies.id) <= 1'),
        };
    }
}
