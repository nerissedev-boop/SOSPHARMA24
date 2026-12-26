<?php

declare(strict_types=1);

namespace App\Modules\Territoire\Services;

use App\Commun\Erreurs\DonneesInvalides;
use App\Commun\Geo\Distance;
use App\Commun\Geo\Geometrie;
use App\Modules\Territoire\Enums\TypeZone;
use App\Modules\Territoire\Models\Ville;
use App\Modules\Territoire\Models\Zone;

/**
 * Commune d'une ville qui n'a pas encore de vrai contour : un cercle autour du centre, au nom de la ville.
 * L'app ne travaille qu'avec des communes : sans elle, une ville ouverte reste invisible (décision 69).
 * Deux contours ne se chevauchent jamais, sinon la commune d'une position serait incertaine.
 */
final class CommuneApproximative
{
    public const SOURCE = 'APPROXIMATIF – cercle autour du centre, à remplacer par le vrai contour';

    /** La ville et ses faubourgs. */
    public const RAYON_KM = 10.0;

    /** Entre deux centres : plus près, c'est sans doute la même ville. */
    private const ECART_MIN_KM = 3.0;

    /** Au-delà, aucun contour ne peut gêner un cercle de 10 km (préselection par rectangle). */
    private const VOISINAGE_KM = 25.0;

    /** À 10 km, le bord du polygone s'écarte du cercle de 85 m au plus. */
    private const SOMMETS = 24;

    /** Crée la commune de la ville, ou recentre son cercle ; un vrai contour n'est jamais touché. */
    public function placer(Ville $ville): void
    {
        $communes = $ville->zones()->where('type', TypeZone::Commune->value)->get();
        $cercle = $communes->firstWhere('contour_source', self::SOURCE);
        if ($communes->isNotEmpty() && $cercle === null) {
            return;
        }

        $lat = (float) $ville->latitude;
        $lng = (float) $ville->longitude;
        $contour = self::cercle($lat, $lng, $this->faireDeLaPlace($ville, $lat, $lng));
        if ($cercle !== null) {
            $cercle->update(['contour' => $contour]);

            return;
        }
        Zone::query()->create([
            'ville_id' => $ville->id,
            'nom' => $ville->nom,
            'type' => TypeZone::Commune,
            'contour' => $contour,
            'contour_source' => self::SOURCE,
            'actif' => true,
        ]);
    }

    /** @return array{type: 'Polygon', coordinates: list<list<list<float>>>} */
    public static function cercle(float $latitude, float $longitude, float $rayonKm): array
    {
        $dLat = rad2deg($rayonKm / 6371.0);
        $dLng = $dLat / cos(deg2rad($latitude));
        $anneau = [];
        for ($i = 0; $i < self::SOMMETS; $i++) {
            $angle = 2 * M_PI * $i / self::SOMMETS;
            $anneau[] = [round($longitude + $dLng * sin($angle), 6), round($latitude + $dLat * cos($angle), 6)];
        }
        $anneau[] = $anneau[0];

        return ['type' => 'Polygon', 'coordinates' => [$anneau]];
    }

    /**
     * Rayon libre autour du centre, en km. Le cercle d'une ville voisine trop proche est réduit à mi-chemin ;
     * un vrai contour ne bouge pas : c'est le nouveau cercle qui se réduit.
     */
    private function faireDeLaPlace(Ville $ville, float $lat, float $lng): float
    {
        $cadre = Distance::rectangle($lat, $lng, self::VOISINAGE_KM * 1000);
        $voisines = Zone::query()->with('ville')
            ->where('ville_id', '!=', $ville->id)
            ->where('type', TypeZone::Commune->value)
            ->where('actif', true)
            ->where('bbox_min_lat', '<=', $cadre->maxLat)->where('bbox_max_lat', '>=', $cadre->minLat)
            ->where('bbox_min_lng', '<=', $cadre->maxLng)->where('bbox_max_lng', '>=', $cadre->minLng)
            ->get();

        $rayon = self::RAYON_KM;
        $aReduire = [];
        foreach ($voisines as $zone) {
            if ($zone->contour_source === self::SOURCE) {
                $centreLat = (float) $zone->centre_lat;
                $centreLng = (float) $zone->centre_lng;
                $distance = Distance::haversine($lat, $lng, $centreLat, $centreLng) / 1000;
                if ($distance < self::ECART_MIN_KM) {
                    throw self::positionRefusee("Cette position est celle de {$zone->ville->nom}, à moins de 3 km : vérifiez les coordonnées.");
                }
                $milieu = $distance / 2 - 0.5;
                $rayonVoisine = Distance::haversine((float) $zone->bbox_max_lat, $centreLng, $centreLat, $centreLng) / 1000;
                if ($rayonVoisine + self::RAYON_KM + 1 > $distance && $rayonVoisine > $milieu) {
                    $aReduire[] = [$zone, self::cercle($centreLat, $centreLng, $milieu)];
                    $rayonVoisine = $milieu;
                }
                $rayon = min($rayon, $distance - $rayonVoisine - 1);

                continue;
            }
            if (Geometrie::contientPoint($zone->contour, $lat, $lng)) {
                throw self::positionRefusee("Cette position est dans la commune {$zone->nom} ({$zone->ville->nom}) : vérifiez les coordonnées.");
            }
            $bord = Geometrie::distanceAuBordM($zone->contour, $lat, $lng) / 1000;
            $rayon = min($rayon, $bord > 2 ? $bord - 1 : $bord / 2);
        }
        foreach ($aReduire as [$zone, $contour]) {
            $zone->update(['contour' => $contour]);
        }

        return $rayon;
    }

    private static function positionRefusee(string $message): DonneesInvalides
    {
        return new DonneesInvalides($message, ['latitude' => [$message]]);
    }
}
