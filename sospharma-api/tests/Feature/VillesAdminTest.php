<?php

declare(strict_types=1);

use App\Commun\Securite\Role;
use App\Modules\Gardes\Enums\StatutTour;
use App\Modules\Gardes\Models\TourGarde;
use App\Modules\Notifications\Models\Appareil;
use App\Modules\Territoire\Enums\StatutVille;
use App\Modules\Territoire\Enums\TypeZone;
use App\Modules\Territoire\Models\Ville;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;

/*
| Tableau des villes du back-office (décision 70) : de quoi décider d'ouvrir une ville de l'intérieur,
| et l'ouverture elle-même, refusée sans pharmacie active. Le 15 déc. 2026 à 10:00 UTC.
*/

beforeEach(function (): void {
    $this->travelTo(now()->parse('2026-12-15T10:00:00Z'));

    $this->abidjan = creerAbidjan();
    creerZone($this->abidjan, 'Riviera 2', [5.350, 5.360, -3.960, -3.950], TypeZone::Quartier);
    creerZone($this->abidjan, 'Ancienne commune', [5.200, 5.210, -4.100, -4.090])->update(['actif' => false]);
    $this->bouake = creerVille($this->abidjan->pays, 'Bouaké', StatutVille::Bientot, 'vi_bke');
    creerZone($this->bouake, 'Bouaké', [7.60, 7.80, -5.10, -4.95]);
    $this->korhogo = creerVille($this->abidjan->pays, 'Korhogo', StatutVille::Bientot, 'vi_kgo');
});

/** Téléphone qui suit $ville, avec ses jours d'utilisation. */
function appareilDeVille(?Ville $ville, array $joursActifs = []): Appareil
{
    $appareil = new Appareil;
    $appareil->forceFill([
        'identifiant_anonyme' => 'villes-'.Str::random(12),
        'jeton_hash' => Appareil::hacherJeton(Str::random(20)),
        'plateforme' => 'android',
        'ville_id' => $ville?->id,
        'notification_garde' => true,
        'actif' => true,
        'created_at' => '2026-10-01 08:00:00',
        'updated_at' => '2026-10-01 08:00:00',
    ])->save();
    foreach ($joursActifs as $jour) {
        DB::table('activite_appareils')->insert(['appareil_id' => $appareil->id, 'jour' => $jour]);
    }

    return $appareil;
}

function tourDe(Ville $ville, string $debut, string $fin, StatutTour $statut = StatutTour::Publie, array $attributs = []): TourGarde
{
    return TourGarde::query()->create($attributs + ['ville_id' => $ville->id, 'debut' => $debut, 'fin' => $fin, 'statut' => $statut]);
}

/** Lignes du tableau, indexées par id public de ville. */
function tableauDesVilles(string $requete = '?per_page=100'): array
{
    $json = test()->getJson('/api/v1/admin/villes'.$requete)->assertOk()->json();
    verifierMeta($json);

    return collect($json['data'])->keyBy('id')->all();
}

describe('GET /admin/villes', function (): void {
    it('donne pour chaque ville ses communes, ses pharmacies, ses tours et ses téléphones', function (): void {
        $plateau = creerPharmacie($this->abidjan, ['nom' => 'Plateau']);
        $cocody = creerPharmacie($this->abidjan, ['nom' => 'Cocody', 'latitude' => null, 'longitude' => null]);
        creerPharmacie($this->abidjan, ['nom' => 'Riviera']);
        $fermee = creerPharmacie($this->abidjan, ['nom' => 'Fermée', 'actif' => false]);
        creerPharmacie($this->bouake, ['latitude' => null, 'longitude' => null]);
        creerPharmacie($this->bouake);

        // Deux tours en cours qui se recouvrent : l'app montre le dernier validé, le tableau aussi.
        tourDe($this->abidjan, '2026-12-13 08:00:00', '2026-12-20 08:00:00', attributs: ['valide_le' => '2026-12-10 09:00:00']);
        $enCours = tourDe($this->abidjan, '2026-12-13 08:00:00', '2026-12-20 08:00:00', attributs: ['valide_le' => '2026-12-12 09:00:00']);
        foreach ([$plateau, $cocody, $fermee] as $pharmacie) {
            $enCours->gardes()->create(['pharmacie_id' => $pharmacie->id, 'debut' => $enCours->debut, 'fin' => $enCours->fin]);
        }
        // Deux gardes de la même pharmacie dans le tour : une seule pharmacie.
        $enCours->gardes()->create(['pharmacie_id' => $plateau->id, 'debut' => '2026-12-19 08:00:00', 'fin' => '2026-12-20 08:00:00']);
        tourDe($this->abidjan, '2026-12-27 08:00:00', '2027-01-03 08:00:00');
        $prochain = tourDe($this->abidjan, '2026-12-20 08:00:00', '2026-12-27 08:00:00');
        tourDe($this->abidjan, '2026-12-20 08:00:00', '2026-12-27 08:00:00', attributs: ['actif' => false]);
        // Brouillons : un à venir, un en cours, un passé et un désactivé ; seuls les deux premiers comptent.
        tourDe($this->abidjan, '2027-01-03 08:00:00', '2027-01-10 08:00:00', StatutTour::Brouillon);
        tourDe($this->abidjan, '2026-12-14 08:00:00', '2026-12-16 08:00:00', StatutTour::Brouillon);
        tourDe($this->abidjan, '2026-12-01 08:00:00', '2026-12-08 08:00:00', StatutTour::Brouillon);
        tourDe($this->abidjan, '2027-01-03 08:00:00', '2027-01-10 08:00:00', StatutTour::Brouillon, ['actif' => false]);

        // Fenêtres finissant le 15 déc. : 7 jours depuis le 9, 30 jours depuis le 16 nov.
        appareilDeVille($this->abidjan, ['2026-12-15', '2026-12-05']);
        appareilDeVille($this->abidjan, ['2026-12-09']);
        appareilDeVille($this->abidjan, ['2026-12-08', '2026-11-16']);
        appareilDeVille($this->abidjan, ['2026-11-15']);
        appareilDeVille($this->abidjan);
        appareilDeVille($this->bouake, ['2026-12-12', '2026-12-13']);
        appareilDeVille(null, ['2026-12-15']);
        Sanctum::actingAs(creerCompte(Role::Admin));

        $villes = tableauDesVilles();

        expect(array_keys($villes))->toBe(['vi_abj', 'vi_bke', 'vi_kgo'])
            ->and($villes['vi_abj'])->toMatchArray(['nom' => 'Abidjan', 'statut' => 'ouverte', 'pays' => 'CI', 'actif' => true])
            ->and($villes['vi_abj']['indicateurs'])->toBe([
                'communes' => 2,
                'pharmacies' => 3,
                'pharmacies_sans_position' => 1,
                'tour_en_cours' => ['id' => $enCours->id_public, 'debut' => '2026-12-13T08:00:00Z', 'fin' => '2026-12-20T08:00:00Z', 'pharmacies' => 2],
                'prochain_tour' => ['id' => $prochain->id_public, 'debut' => '2026-12-20T08:00:00Z', 'fin' => '2026-12-27T08:00:00Z'],
                'tours_non_publies' => 2,
                'utilisateurs' => ['installations' => 5, 'actifs_7_jours' => 2, 'actifs_30_jours' => 3],
            ])
            ->and($villes['vi_bke']['indicateurs'])->toBe([
                'communes' => 1,
                'pharmacies' => 2,
                'pharmacies_sans_position' => 1,
                'tour_en_cours' => null,
                'prochain_tour' => null,
                'tours_non_publies' => 0,
                'utilisateurs' => ['installations' => 1, 'actifs_7_jours' => 1, 'actifs_30_jours' => 1],
            ])
            ->and($villes['vi_kgo']['indicateurs'])->toMatchArray(['communes' => 0, 'pharmacies' => 0, 'tour_en_cours' => null]);
    });

    it('compte les indicateurs en un nombre de requêtes qui ne dépend pas du nombre de villes', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));
        $requetes = function (): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            test()->getJson('/api/v1/admin/villes?per_page=100')->assertOk();
            DB::disableQueryLog();

            return count(DB::getQueryLog());
        };

        $avecTroisVilles = $requetes();
        foreach (['Man', 'Daloa', 'San-Pédro', 'Odienné'] as $nom) {
            creerPharmacie(creerVille($this->abidjan->pays, $nom, StatutVille::Bientot));
        }

        expect($requetes())->toBe($avecTroisVilles);
    });

    it('tient les 31 villes de l\'intérieur et Abidjan sur une page de 100, pas au-delà', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));

        $this->getJson('/api/v1/admin/villes?per_page=100')->assertOk()->assertJsonPath('meta.pagination.per_page', 100);
        $this->getJson('/api/v1/admin/villes?per_page=101')->assertStatus(400)->assertJsonPath('error.code', 'BAD_REQUEST');
    });

    it('garde ses filtres', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));

        expect(array_keys(tableauDesVilles('?filter[statut]=bientot')))->toBe(['vi_bke', 'vi_kgo']);
    });

    it('est réservé à l\'admin', function (): void {
        $this->getJson('/api/v1/admin/villes')->assertUnauthorized()->assertJsonPath('error.code', 'UNAUTHENTICATED');

        Sanctum::actingAs(creerCompte(Role::EditeurVille, $this->bouake));
        $this->getJson('/api/v1/admin/villes')->assertForbidden()->assertJsonPath('error.code', 'FORBIDDEN');
    });

    it('ne montre aucun indicateur sur la route publique de l\'app', function (): void {
        appareilDeVille($this->abidjan, ['2026-12-15']);

        $villes = $this->getJson('/api/v1/pays/CI/villes')->assertOk()->json('data');

        expect($villes)->toHaveCount(3);
        foreach ($villes as $ville) {
            expect($ville)->not->toHaveKey('indicateurs');
        }
    });
});

describe('PATCH /admin/villes/{ville} : ouverture', function (): void {
    it('ouvre une ville avec le seul statut, sans tour en cours, et journalise qui l\'a fait', function (): void {
        creerPharmacie($this->bouake);
        $admin = creerCompte(Role::Admin);
        Sanctum::actingAs($admin);
        Log::spy();

        $this->patchJson('/api/v1/admin/villes/vi_bke', ['statut' => 'ouverte'])
            ->assertOk()
            ->assertJsonPath('data.statut', 'ouverte')
            ->assertJsonPath('data.nom', 'Bouaké')
            ->assertJsonPath('data.centre.lat', 5.345);

        expect($this->bouake->fresh()->statut)->toBe(StatutVille::Ouverte);
        Log::shouldHaveReceived('info')->withArgs(fn (string $message, array $contexte): bool => $message === 'Ville ouverte dans l\'app'
            && $contexte === ['ville' => 'vi_bke', 'compte_id' => $admin->id, 'statut_avant' => 'bientot', 'statut_apres' => 'ouverte'])->once();
    });

    it('refuse d\'ouvrir une ville sans pharmacie active', function (): void {
        creerPharmacie($this->korhogo, ['actif' => false]);
        Sanctum::actingAs(creerCompte(Role::Admin));
        Log::spy();

        $json = $this->patchJson('/api/v1/admin/villes/vi_kgo', ['statut' => 'ouverte'])
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'VALIDATION_FAILED')
            ->assertJsonPath('error.message', "Impossible d’ouvrir Korhogo\u{00A0}: aucune pharmacie active.")
            ->assertJsonPath('error.details.statut.0', "Impossible d’ouvrir Korhogo\u{00A0}: aucune pharmacie active.")
            ->json();

        verifierMeta($json);
        expect($this->korhogo->fresh()->statut)->toBe(StatutVille::Bientot);
        Log::shouldNotHaveReceived('info');
    });

    it('crée une ville « bientôt » et refuse de la créer déjà ouverte', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));
        $ville = ['pays' => 'CI', 'nom' => 'Man', 'latitude' => 7.41, 'longitude' => -7.55];

        $this->postJson('/api/v1/admin/villes', $ville + ['statut' => 'ouverte'])
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'VALIDATION_FAILED')
            ->assertJsonStructure(['error' => ['details' => ['statut']]]);
        expect(Ville::query()->where('nom', 'Man')->exists())->toBeFalse();

        $this->postJson('/api/v1/admin/villes', $ville + ['statut' => 'bientot'])
            ->assertCreated()
            ->assertJsonPath('data.statut', 'bientot');
    });

    it('laisse modifier une ville déjà ouverte sans revérifier ses pharmacies', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));

        $this->patchJson('/api/v1/admin/villes/vi_abj', ['statut' => 'ouverte', 'nom' => 'Abidjan'])->assertOk();
    });

    it('refuse un statut inconnu et une ville inconnue', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));

        $this->patchJson('/api/v1/admin/villes/vi_bke', ['statut' => 'fermee'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('statut', 'error.details');
        $this->patchJson('/api/v1/admin/villes/vi_inconnue', ['statut' => 'ouverte'])->assertNotFound()->assertJsonPath('error.code', 'NOT_FOUND');
    });

    it('n\'est pas permise à l\'éditeur, même de sa propre ville', function (): void {
        creerPharmacie($this->bouake);

        $this->patchJson('/api/v1/admin/villes/vi_bke', ['statut' => 'ouverte'])->assertUnauthorized();
        Sanctum::actingAs(creerCompte(Role::EditeurVille, $this->bouake));
        $this->patchJson('/api/v1/admin/villes/vi_bke', ['statut' => 'ouverte'])->assertForbidden()->assertJsonPath('error.code', 'FORBIDDEN');

        expect($this->bouake->fresh()->statut)->toBe(StatutVille::Bientot);
    });
});

it('parcours : l\'admin lit le tableau, ouvre Bouaké, l\'app la voit ouverte, puis il la referme', function (): void {
    creerPharmacie($this->bouake);
    Sanctum::actingAs(creerCompte(Role::Admin));
    Log::spy();

    $avant = tableauDesVilles('?filter[statut]=bientot');
    expect($avant['vi_bke']['indicateurs']['pharmacies'])->toBe(1)
        ->and($avant['vi_bke']['indicateurs']['tour_en_cours'])->toBeNull();

    $this->patchJson('/api/v1/admin/villes/vi_bke', ['statut' => 'ouverte'])->assertOk();

    expect(collect($this->getJson('/api/v1/pays/CI/villes')->assertOk()->json('data'))->firstWhere('id', 'vi_bke')['statut'])->toBe('ouverte')
        ->and(array_keys(tableauDesVilles('?filter[statut]=ouverte')))->toBe(['vi_abj', 'vi_bke']);

    $this->patchJson('/api/v1/admin/villes/vi_bke', ['statut' => 'bientot'])->assertOk()->assertJsonPath('data.statut', 'bientot');
    Log::shouldHaveReceived('info')->withArgs(fn (string $message): bool => $message === 'Ville repassée à « bientôt »')->once();
});
