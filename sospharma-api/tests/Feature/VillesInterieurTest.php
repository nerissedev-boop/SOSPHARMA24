<?php

declare(strict_types=1);

use App\Commun\Erreurs\DonneesInvalides;
use App\Commun\Geo\Distance;
use App\Commun\Securite\Role;
use App\Modules\Gardes\Enums\StatutTour;
use App\Modules\Gardes\Models\TourGarde;
use App\Modules\Territoire\Enums\StatutVille;
use App\Modules\Territoire\Enums\TypeZone;
use App\Modules\Territoire\Models\Ville;
use App\Modules\Territoire\Models\Zone;
use App\Modules\Territoire\Services\CatalogueVilles;
use App\Modules\Territoire\Services\GestionVilles;
use Database\Seeders\TerritoireSeeder;
use Database\Seeders\VillesInterieurSeeder;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

/*
| Villes de l'intérieur (décision 69) : chacune reçoit une commune à son nom, un cercle autour de son centre,
| pour que l'app, qui ne travaille qu'avec des communes, les montre une fois ouvertes.
| Abidjan et ses 13 communes de TerritoireSeeder (rectangles fictifs), puis les 30 villes.
*/

const CENTRE_BOUAKE = ['lat' => 7.690600, 'lng' => -5.030300];

beforeEach(function (): void {
    $this->seed([TerritoireSeeder::class, VillesInterieurSeeder::class]);
    $this->bouake = Ville::query()->where('nom', 'Bouaké')->firstOrFail();
    $this->communeBouake = Zone::query()->where('ville_id', $this->bouake->id)->sole();
});

function depuisPosition(float $lat, float $lng): TestResponse
{
    return test()->getJson("/api/v1/zones/depuis-position?lat={$lat}&lng={$lng}");
}

it('donne à chaque ville de l\'intérieur une seule commune, à son nom, au contour approximatif', function (): void {
    $villes = Ville::query()->where('nom', '!=', 'Abidjan')->with('zones')->get();

    expect($villes)->toHaveCount(33);
    foreach ($villes as $ville) {
        $commune = $ville->zones->sole();
        $sommet = $commune->contour['coordinates'][0][0];
        $rayonM = (VillesInterieurSeeder::RAYONS_KM[$ville->nom] ?? VillesInterieurSeeder::RAYON_KM) * 1000;

        expect($commune->nom)->toBe($ville->nom)
            ->and($commune->type)->toBe(TypeZone::Commune)
            ->and($commune->actif)->toBeTrue()
            ->and($commune->contour_source)->toBe(VillesInterieurSeeder::SOURCE_CONTOUR)
            ->and($commune->contour['coordinates'][0])->toHaveCount(25)
            ->and(abs((float) $commune->centre_lat - (float) $ville->latitude))->toBeLessThan(0.00001)
            ->and(abs((float) $commune->centre_lng - (float) $ville->longitude))->toBeLessThan(0.00001)
            ->and(abs(Distance::metres((float) $ville->latitude, (float) $ville->longitude, $sommet[1], $sommet[0]) - $rayonM))->toBeLessThan(20);
    }
});

it('se relance sans recréer ni écraser une commune, et laisse une ville déjà découpée', function (): void {
    $this->communeBouake->update(['contour' => TerritoireSeeder::rectangle(7.60, 7.80, -5.10, -4.95), 'contour_source' => 'Relevé de la mairie']);
    $korhogo = Ville::query()->where('nom', 'Korhogo')->firstOrFail();
    Zone::query()->where('ville_id', $korhogo->id)->delete();
    creerZone($korhogo, 'Centre', [9.40, 9.50, -5.70, -5.55]);
    $avant = Zone::query()->count();

    $this->seed(VillesInterieurSeeder::class);

    expect(Zone::query()->count())->toBe($avant)
        ->and($this->communeBouake->fresh()->contour_source)->toBe('Relevé de la mairie')
        ->and(Zone::query()->where('ville_id', $korhogo->id)->pluck('nom')->all())->toBe(['Centre']);
});

it('ne fait se toucher aucun contour, entre villes ni avec les communes d\'Abidjan (1 km de marge)', function (): void {
    $cercles = [];
    foreach (VillesInterieurSeeder::VILLES as $nom => [$lat, $lng]) {
        $cercles[$nom] = [$lat, $lng, (VillesInterieurSeeder::RAYONS_KM[$nom] ?? VillesInterieurSeeder::RAYON_KM) * 1000];
    }

    $noms = array_keys($cercles);
    foreach ($noms as $i => $a) {
        foreach (array_slice($noms, $i + 1) as $b) {
            $ecart = Distance::haversine($cercles[$a][0], $cercles[$a][1], $cercles[$b][0], $cercles[$b][1]) - $cercles[$a][2] - $cercles[$b][2];
            expect($ecart)->toBeGreaterThan(1000, "{$a} et {$b}");
        }
        foreach (TerritoireSeeder::COMMUNES as [$commune, $minLat, $maxLat, $minLng, $maxLng]) {
            // Point du rectangle le plus proche du centre de la ville.
            $lat = max($minLat, min($maxLat, $cercles[$a][0]));
            $lng = max($minLng, min($maxLng, $cercles[$a][1]));
            expect(Distance::haversine($cercles[$a][0], $cercles[$a][1], $lat, $lng) - $cercles[$a][2])->toBeGreaterThan(1000, "{$a} et {$commune}");
        }
    }
});

it('reconnaît Grand-Bassam et Dabou, sans empiéter sur Port-Bouët ni Songon', function (): void {
    $grandBassam = Ville::query()->where('nom', 'Grand-Bassam')->firstOrFail();
    $dabou = Ville::query()->where('nom', 'Dabou')->firstOrFail();

    // Villes « bientôt » : la position est reconnue, l'app annonce l'ouverture prochaine.
    depuisPosition(5.2118, -3.7388)->assertStatus(422)
        ->assertJsonPath('error.code', 'ZONE_NOT_COVERED')
        ->assertJsonPath('error.details.ville.0', $grandBassam->id_public);
    depuisPosition(5.3256, -4.3767)->assertStatus(422)
        ->assertJsonPath('error.details.ville.0', $dabou->id_public);
    // Bord est de Dabou (4,5 km du centre), puis Songon à 1 km de son bord ouest.
    depuisPosition(5.3256, -4.3361)->assertStatus(422)
        ->assertJsonPath('error.details.ville.0', $dabou->id_public);
    depuisPosition(5.3300, -4.3100)->assertOk()
        ->assertJsonPath('data.commune.nom', 'Songon')
        ->assertJsonPath('data.libelle', 'Songon, Abidjan');
    depuisPosition(5.2500, -3.9500)->assertOk()->assertJsonPath('data.commune.nom', 'Port-Bouët');
});

it('montre Bouaké une fois ouverte : position, villes, communes, garde en cours et recherche', function (): void {
    $situee = creerPharmacie($this->bouake, ['nom' => 'Pharmacie du Centre', 'zone_id' => $this->communeBouake->id, 'latitude' => 7.6950, 'longitude' => -5.0300]);
    $sansPosition = creerPharmacie($this->bouake, ['nom' => 'Pharmacie du Marché', 'zone_id' => $this->communeBouake->id, 'latitude' => null, 'longitude' => null]);
    $tour = TourGarde::query()->create([
        'ville_id' => $this->bouake->id, 'debut' => now()->subDay(), 'fin' => now()->addDays(6), 'statut' => StatutTour::Publie,
    ]);
    foreach ([$situee, $sansPosition] as $pharmacie) {
        $tour->gardes()->create(['pharmacie_id' => $pharmacie->id, 'debut' => $tour->debut, 'fin' => $tour->fin]);
    }

    depuisPosition(CENTRE_BOUAKE['lat'], CENTRE_BOUAKE['lng'])->assertStatus(422)->assertJsonPath('error.code', 'ZONE_NOT_COVERED');

    $this->bouake->update(['statut' => StatutVille::Ouverte]);

    $json = depuisPosition(CENTRE_BOUAKE['lat'], CENTRE_BOUAKE['lng'])->assertOk()
        ->assertJsonPath('data.commune.id', $this->communeBouake->id_public)
        ->assertJsonPath('data.ville.id', $this->bouake->id_public)
        ->assertJsonPath('data.libelle', 'Bouaké')
        ->json();
    verifierMeta($json);
    // 9 km au nord : encore Bouaké ; 12 km : hors de la commune approximative.
    depuisPosition(7.7715, -5.0303)->assertOk()->assertJsonPath('data.commune.nom', 'Bouaké');
    depuisPosition(7.7985, -5.0303)->assertStatus(422)->assertJsonPath('error.code', 'ZONE_NOT_COVERED');

    $villes = collect($this->getJson('/api/v1/pays/CI/villes')->assertOk()->json('data'))->keyBy('nom');
    expect($villes['Bouaké']['statut'])->toBe('ouverte')
        ->and($villes['Bouaké']['nombre_communes'])->toBe(1)
        ->and($villes['Abidjan']['nombre_communes'])->toBe(13)
        ->and($villes['Korhogo']['statut'])->toBe('bientot');

    $this->getJson("/api/v1/villes/{$this->bouake->id_public}/compteurs")->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.zone.nom', 'Bouaké')
        ->assertJsonPath('data.0.pharmacies', 2)
        ->assertJsonPath('data.0.gardes', 2);
    $this->getJson("/api/v1/villes/{$this->bouake->id_public}/zones")->assertOk()->assertJsonCount(1, 'data');

    // Garde en cours : la pharmacie sans position vient après celle qu'on sait situer, sans distance.
    $gardes = $this->getJson("/api/v1/gardes/en-cours?ville={$this->bouake->id_public}&lat=".CENTRE_BOUAKE['lat'].'&lng='.CENTRE_BOUAKE['lng'])
        ->assertOk()->json('data.pharmacies');
    expect(array_column($gardes, 'nom'))->toBe(['Pharmacie du Centre', 'Pharmacie du Marché'])
        ->and($gardes[0]['distance_m'])->toBeInt()
        ->and($gardes[1]['position'])->toBeNull()
        ->and($gardes[1]['distance_m'])->toBeNull()
        ->and($gardes[1]['zone']['nom'])->toBe('Bouaké');

    // Proches : recherche par rectangle, la pharmacie sans position n'y est pas (décision 54) ; la recherche la trouve.
    $proches = $this->getJson('/api/v1/pharmacies/proches?lat='.CENTRE_BOUAKE['lat'].'&lng='.CENTRE_BOUAKE['lng'])->assertOk()->json('data');
    expect(array_column($proches, 'nom'))->toBe(['Pharmacie du Centre']);
    $trouvees = $this->getJson("/api/v1/pharmacies/recherche?q=March&ville={$this->bouake->id_public}&lat=".CENTRE_BOUAKE['lat'].'&lng='.CENTRE_BOUAKE['lng'])
        ->assertOk()->json('data');
    expect(array_column($trouvees, 'nom'))->toBe(['Pharmacie du Marché'])
        ->and($trouvees[0]['distance_m'])->toBeNull();
});

it('range les pharmacies sans commune dans la commune unique de leur ville, en simulation puis pour de bon', function (): void {
    $abidjan = Ville::query()->where('nom', 'Abidjan')->firstOrFail();
    $sansCommune = creerPharmacie($this->bouake, ['nom' => 'Pharmacie de la Gare', 'latitude' => null, 'longitude' => null]);
    $dejaRangee = creerPharmacie($this->bouake, ['nom' => 'Pharmacie du Centre', 'zone_id' => $this->communeBouake->id]);
    $aAbidjan = creerPharmacie($abidjan, ['nom' => 'Pharmacie sans commune']);

    $this->artisan('pharmacies:rattacher-commune-unique', ['--simulation' => true])
        ->expectsOutputToContain('1 pharmacie(s) sans commune dans 1 ville(s) à commune unique (simulation')
        ->assertSuccessful();
    expect($sansCommune->fresh()->zone_id)->toBeNull();

    $this->artisan('pharmacies:rattacher-commune-unique')->assertSuccessful();
    expect($sansCommune->fresh()->zone_id)->toBe($this->communeBouake->id)
        ->and($dejaRangee->fresh()->zone_id)->toBe($this->communeBouake->id)
        // Abidjan a 13 communes : la commune s'y déduit de la position, la commande n'y touche pas.
        ->and($aAbidjan->fresh()->zone_id)->toBeNull();

    $this->artisan('pharmacies:rattacher-commune-unique')
        ->expectsOutputToContain('0 pharmacie(s) sans commune')
        ->assertSuccessful();
});

describe('création et modification depuis le back-office', function (): void {
    beforeEach(function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));
        $this->creer = fn (string $nom, float $lat, float $lng): TestResponse => $this->postJson('/api/v1/admin/villes', [
            'pays' => 'CI', 'nom' => $nom, 'statut' => 'bientot', 'latitude' => $lat, 'longitude' => $lng,
        ]);
        $this->rayon = fn (Zone $z): float => Distance::haversine($z->rectangle()->maxLat, (float) $z->centre_lng, (float) $z->centre_lat, (float) $z->centre_lng) / 1000;
    });

    it('crée la ville avec sa commune, reconnue par sa position', function (): void {
        $id = ($this->creer)('Séguéla', 7.9614, -6.6702)->assertCreated()->assertJsonPath('data.statut', 'bientot')->json('data.id');

        $commune = Ville::query()->where('id_public', $id)->sole()->zones->sole();
        expect($commune->nom)->toBe('Séguéla')->and(($this->rayon)($commune))->toEqualWithDelta(10.0, 0.1);
        depuisPosition(7.9614, -6.6702)->assertStatus(422)->assertJsonPath('error.details.ville.0', $id);
    });

    it('réduit les deux cercles de villes voisines au lieu de les faire se chevaucher', function (): void {
        ($this->creer)('N\'Douci', 5.8651, -4.7631)->assertCreated();

        $a = Zone::query()->where('nom', 'N\'Douci')->sole();
        $b = Zone::query()->where('nom', 'Tiassalé')->sole();
        $ecart = Distance::haversine((float) $a->centre_lat, (float) $a->centre_lng, (float) $b->centre_lat, (float) $b->centre_lng) / 1000;
        expect(($this->rayon)($a))->toBeGreaterThan(2.0)
            ->and(($this->rayon)($a) + ($this->rayon)($b))->toBeLessThan($ecart);
    });

    it('refuse un doublon à l\'accent près, le nom d\'une commune et une position déjà prise', function (): void {
        ($this->creer)('BOUAKE', 8.5, -5.5)->assertUnprocessable()->assertJsonPath('error.details.nom.0', 'Bouaké existe déjà.');
        ($this->creer)('Songon', 8.5, -5.5)->assertUnprocessable()->assertJsonPath('error.details.nom.0', 'Songon est déjà une commune de Abidjan.');
        ($this->creer)('Ville Test', 7.6950, -5.0300)->assertUnprocessable()->assertJsonValidationErrors('latitude', 'error.details');
        ($this->creer)('Ville Test', 5.33, -4.31)->assertUnprocessable()->assertJsonValidationErrors('latitude', 'error.details');
        expect(Ville::query()->where('nom', 'Ville Test')->exists())->toBeFalse();
    });

    it('renomme et déplace la commune avec la ville, sans toucher un vrai contour', function (): void {
        $this->patchJson("/api/v1/admin/villes/{$this->bouake->id_public}", ['nom' => 'Bouaké Ville', 'latitude' => 7.75, 'longitude' => -5.03])->assertOk();
        expect($this->communeBouake->fresh()->nom)->toBe('Bouaké Ville')
            ->and((float) $this->communeBouake->fresh()->centre_lat)->toEqualWithDelta(7.75, 0.0001);

        $this->communeBouake->fresh()->update(['contour_source' => 'Relevé de la mairie']);
        $this->patchJson("/api/v1/admin/villes/{$this->bouake->id_public}", ['latitude' => 7.70])->assertOk();
        expect((float) $this->communeBouake->fresh()->centre_lat)->toEqualWithDelta(7.75, 0.0001);
    });

    it('propose les villes connues pas encore en base', function (): void {
        $catalogue = collect($this->getJson('/api/v1/admin/villes/catalogue?pays=CI')->assertOk()->json('data'))->keyBy('nom');
        expect($catalogue)->toHaveKey('Séguéla')->not->toHaveKey('Bouaké')->not->toHaveKey('Oumé');

        Sanctum::actingAs(creerCompte(Role::EditeurVille, $this->bouake));
        $this->getJson('/api/v1/admin/villes/catalogue?pays=CI')->assertForbidden();
    });

    it('accepte toutes les villes du catalogue', function (): void {
        // Par le service : la route limite le nombre de demandes par minute.
        $refus = [];
        foreach (app(CatalogueVilles::class)->aCreer('CI') as $v) {
            try {
                app(GestionVilles::class)->creer(['pays' => 'CI', 'nom' => $v['nom'], 'statut' => 'bientot', 'latitude' => $v['centre']['lat'], 'longitude' => $v['centre']['lng']], null);
            } catch (DonneesInvalides $e) {
                $refus[] = "{$v['nom']} : {$e->getMessage()}";
            }
        }
        expect($refus)->toBe([]);
    });
});
