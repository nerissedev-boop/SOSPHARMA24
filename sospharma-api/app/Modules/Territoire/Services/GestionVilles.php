<?php

declare(strict_types=1);

namespace App\Modules\Territoire\Services;

use App\Commun\Securite\CompteAvecRole;
use App\Modules\Territoire\Contrats\CompteurPharmaciesVilles;
use App\Modules\Territoire\Enums\StatutVille;
use App\Modules\Territoire\Exceptions\OuvertureVilleImpossible;
use App\Modules\Territoire\Models\Ville;
use Illuminate\Support\Facades\Log;

/** Modification d'une ville par l'admin ; l'ouverture la rend visible dans l'app. */
final class GestionVilles
{
    public function __construct(private readonly CompteurPharmaciesVilles $pharmacies) {}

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

        $ville->update($donnees);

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
}
