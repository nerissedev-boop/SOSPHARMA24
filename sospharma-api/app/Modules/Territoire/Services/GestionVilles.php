<?php

declare(strict_types=1);

namespace App\Modules\Territoire\Services;

use App\Commun\Erreurs\DonneesInvalides;
use App\Commun\Securite\CompteAvecRole;
use App\Modules\Territoire\Contrats\CompteurPharmaciesVilles;
use App\Modules\Territoire\Enums\StatutVille;
use App\Modules\Territoire\Enums\TypeZone;
use App\Modules\Territoire\Exceptions\OuvertureVilleImpossible;
use App\Modules\Territoire\Models\Pays;
use App\Modules\Territoire\Models\Ville;
use App\Modules\Territoire\Models\Zone;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/** Création et modification d'une ville par l'admin ; l'ouverture la rend visible dans l'app. */
final class GestionVilles
{
    public function __construct(
        private readonly CompteurPharmaciesVilles $pharmacies,
        private readonly CommuneApproximative $communes,
    ) {}

    /**
     * Ville « bientôt », avec sa commune approximative : sans elle, l'app ne montrerait rien une fois ouverte.
     *
     * @param  array<string, mixed>  $donnees  validées par EnregistrerVilleRequest
     */
    public function creer(array $donnees, ?CompteAvecRole $auteur): Ville
    {
        $donnees['pays_id'] = (int) Pays::query()->where('code', $donnees['pays'])->value('id');
        unset($donnees['pays']);
        $this->verifierNom((string) $donnees['nom'], $donnees['pays_id'], null);

        $ville = DB::transaction(function () use ($donnees): Ville {
            $ville = Ville::query()->create($donnees);
            $this->communes->placer($ville);

            return $ville;
        });
        Log::info('Ville créée', ['ville' => $ville->id_public, 'nom' => $ville->nom, 'compte_id' => $auteur?->idInterne()]);

        return $ville;
    }

    /** @param array<string, mixed> $donnees validées par EnregistrerVilleRequest */
    public function modifier(Ville $ville, array $donnees, ?CompteAvecRole $auteur): Ville
    {
        $avant = $ville->statut;
        $apres = isset($donnees['statut']) ? StatutVille::from((string) $donnees['statut']) : $avant;

        // Une ville ouverte sans pharmacie montrerait une liste vide ; sans tour en cours, l'app montre
        // quand même les pharmacies ouvertes : permis, le back-office avertit.
        if ($apres === StatutVille::Ouverte && $avant !== StatutVille::Ouverte
            && $this->pharmacies->pharmaciesParVille([$ville->id])[$ville->id]['pharmacies'] === 0) {
            throw new OuvertureVilleImpossible($ville->nom);
        }

        if (isset($donnees['nom'])) {
            $this->verifierNom((string) $donnees['nom'], $ville->pays_id, $ville);
        }

        DB::transaction(function () use ($ville, $donnees): void {
            $ancienneCle = Ville::cleNom($ville->nom);
            $ville->update($donnees);
            // La commune au nom de la ville la suit : l'import de la liste de garde les reconnaît par ce nom commun.
            if ($ville->wasChanged('nom')) {
                $ville->zones()->where('type', TypeZone::Commune->value)->get()
                    ->filter(fn (Zone $z): bool => Ville::cleNom($z->nom) === $ancienneCle)
                    ->each(fn (Zone $z) => $z->update(['nom' => $ville->nom]));
            }
            if ($ville->wasChanged(['latitude', 'longitude'])) {
                $this->communes->placer($ville);
            }
        });

        if ($apres !== $avant) {
            Log::info($apres === StatutVille::Ouverte ? 'Ville ouverte dans l\'app' : 'Ville repassée à « bientôt »', [
                'ville' => $ville->id_public,
                'compte_id' => $auteur?->idInterne(),
                'statut_avant' => $avant->value,
                'statut_apres' => $apres->value,
            ]);
        }

        return $ville;
    }

    /** Un nom à l'accent près donnerait deux villes pour la même liste de garde. */
    private function verifierNom(string $nom, int $paysId, ?Ville $sauf): void
    {
        $cle = Ville::cleNom($nom);
        $message = null;
        if ($cle === '') {
            $message = 'Écrivez le nom de la ville.';
        }
        $homonyme = Ville::query()->where('pays_id', $paysId)->when($sauf !== null, fn ($r) => $r->whereKeyNot($sauf?->id))
            ->get(['id', 'nom', 'actif'])->first(fn (Ville $v): bool => Ville::cleNom($v->nom) === $cle);
        if ($homonyme !== null) {
            $message = "{$homonyme->nom} existe déjà".($homonyme->actif ? '.' : ', mais elle est désactivée.');
        }
        // « Songon » est une commune d'Abidjan : une ville du même nom prendrait ses lignes à l'import.
        $commune = $message !== null ? null : Zone::query()->with('ville')->where('actif', true)->where('type', TypeZone::Commune->value)
            ->when($sauf !== null, fn ($r) => $r->where('ville_id', '!=', $sauf?->id))
            ->whereHas('ville', fn ($r) => $r->where('pays_id', $paysId))
            ->get(['id', 'nom', 'ville_id'])->first(fn (Zone $z): bool => Ville::cleNom($z->nom) === $cle);
        if ($commune !== null) {
            $message = "{$commune->nom} est déjà une commune de {$commune->ville->nom}.";
        }
        if ($message !== null) {
            throw new DonneesInvalides($message, ['nom' => [$message]]);
        }
    }
}
