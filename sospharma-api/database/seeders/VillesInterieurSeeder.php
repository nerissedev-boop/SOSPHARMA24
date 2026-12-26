<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Modules\Territoire\Enums\StatutVille;
use App\Modules\Territoire\Enums\TypeZone;
use App\Modules\Territoire\Models\Pays;
use App\Modules\Territoire\Models\Ville;
use App\Modules\Territoire\Models\Zone;
use App\Modules\Territoire\Services\CommuneApproximative;
use Illuminate\Database\Seeder;

/**
 * Villes de l'intérieur citées par les listes de garde de l'Ordre (semaines du 12 et du 26 décembre 2026), créées
 * « bientôt » : la liste de garde peut y être importée, l'app ne les ouvre pas encore.
 *
 * Position : centre approximatif de la ville (sert au centrage de la carte, pas au calcul des distances).
 * Bayota et Diégonéfla : corrigées le 26 déc. 2026 d'après OpenStreetMap (elles étaient à 55 et 17 km de là).
 * Une ville de plus se crée au back-office (écran Villes), sans passer par ici.
 *
 * Chaque ville reçoit une commune du même nom : l'app ne travaille qu'avec des communes (position détectée,
 * liste de garde par commune). Son contour est un cercle autour du centre, en attendant le vrai.
 *
 * Sans effet sur une ville déjà en base (même nom dans le pays) : ce qui a été réglé à la main est gardé.
 * La commune n'est créée que si la ville n'en a encore aucune (contour importé ou saisi à la main gardé).
 * En ligne : php artisan db:seed --class=VillesInterieurSeeder --force
 */
class VillesInterieurSeeder extends Seeder
{
    /** nom => [latitude, longitude] */
    public const VILLES = [
        'Abengourou' => [6.729700, -3.496400],
        'Aboisso' => [5.467700, -3.207100],
        'Adiaké' => [5.286300, -3.304000],
        'Adzopé' => [6.107200, -3.860300],
        'Agboville' => [5.928000, -4.213100],
        'Agnibilékrou' => [7.131100, -3.204200],
        'Azaguié' => [5.632800, -4.085600],
        'Bayota' => [6.464800, -5.954300],
        'Bondoukou' => [8.039800, -2.798400],
        'Bonoua' => [5.271700, -3.596100],
        'Bouaflé' => [6.990300, -5.744200],
        'Bouaké' => [7.690600, -5.030300],
        'Dabou' => [5.325600, -4.376700],
        'Daloa' => [6.877400, -6.450200],
        'Danané' => [7.259600, -8.155000],
        'Diégonéfla' => [6.284500, -5.576400],
        'Divo' => [5.837200, -5.357200],
        'Duékoué' => [6.741900, -7.349200],
        'Gagnoa' => [6.131900, -5.950600],
        'Grand-Bassam' => [5.211800, -3.738800],
        'Guiglo' => [6.543600, -7.493500],
        'Hiré' => [6.183300, -5.283300],
        'Issia' => [6.492200, -6.585600],
        'Katiola' => [8.137200, -5.100900],
        'Korhogo' => [9.458000, -5.629600],
        'Man' => [7.412500, -7.553800],
        'Odienné' => [9.505100, -7.564300],
        'Oumé' => [6.382400, -5.417600],
        'San-Pédro' => [4.748500, -6.636300],
        'Sinfra' => [6.621000, -5.911400],
        'Soubré' => [5.785600, -6.608300],
        'Tiassalé' => [5.898400, -4.822800],
        'Yamoussoukro' => [6.827600, -5.289300],
    ];

    /** Rayon du cercle qui tient lieu de commune : la ville et ses faubourgs. */
    public const RAYON_KM = 10;

    /**
     * Villes trop proches d'une voisine pour 10 km : deux contours qui se chevauchent rendraient la commune
     * d'une position incertaine. Bonoua et Grand-Bassam sont à 17 km l'une de l'autre, Adiaké à 23 km d'Aboisso,
     * Dabou à 6 km du contour de Songon (Abidjan), Bayota à 18 km de Sinfra, Diégonéfla à 21 km d'Oumé,
     * Azaguié au nord d'Anyama (Abidjan).
     */
    public const RAYONS_KM = [
        'Adiaké' => 8,
        'Azaguié' => 5,
        'Bayota' => 6,
        'Bonoua' => 7,
        'Dabou' => 5,
        'Diégonéfla' => 9,
        'Grand-Bassam' => 7,
        'Oumé' => 9,
    ];

    public const SOURCE_CONTOUR = CommuneApproximative::SOURCE;

    public function run(): void
    {
        $pays = Pays::query()->where('code', 'CI')->firstOrFail();

        foreach (self::VILLES as $nom => [$latitude, $longitude]) {
            $ville = Ville::query()->firstOrCreate(['pays_id' => $pays->id, 'nom' => $nom], [
                'statut' => StatutVille::Bientot,
                'latitude' => $latitude,
                'longitude' => $longitude,
                'actif' => true,
            ]);

            if ($ville->zones()->where('type', TypeZone::Commune->value)->exists()) {
                continue;
            }
            // Centre lu en base : il a pu être corrigé à la main depuis la création de la ville.
            Zone::query()->create([
                'ville_id' => $ville->id,
                'nom' => $nom,
                'type' => TypeZone::Commune,
                'contour' => CommuneApproximative::cercle((float) $ville->latitude, (float) $ville->longitude, self::RAYONS_KM[$nom] ?? self::RAYON_KM),
                'contour_source' => self::SOURCE_CONTOUR,
                'actif' => true,
            ]);
        }
    }
}
