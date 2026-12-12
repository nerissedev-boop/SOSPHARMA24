<?php

declare(strict_types=1);

use App\Commun\Securite\Role;
use App\Modules\Gardes\Enums\StatutTour;
use App\Modules\Gardes\Models\TourGarde;
use App\Modules\Pharmacies\Models\Pharmacie;
use App\Modules\Pharmacies\Services\ImportPharmaciesOsm;
use App\Modules\Releves\Enums\StatutReleve;
use App\Modules\Releves\Enums\TypeReleve;
use App\Modules\Releves\Models\Releve;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;

/*
| Position confirmée sur place (décision 65) : seule une position mesurée par un relevé validé,
| ou attestée par l'équipe, donne une distance sûre. Toute autre écriture des coordonnées
| (OSM, import, saisie sans la case) la rend approximative.
*/

beforeEach(function (): void {
    Storage::fake('local');
    Storage::fake('public');
    $this->travelTo(now()->parse('2026-12-12T10:00:00Z'));
    $this->abidjan = creerAbidjan();
    $this->yamoussoukro = creerVille($this->abidjan->pays, 'Yamoussoukro');
});

/** Relevé d'agent à Cocody, façade envoyée, prêt à valider ; renvoie son identifiant public. */
function releveSurPlace(object $test, array $surcharges = []): string
{
    $agent = creerAgent($test->abidjan);
    Sanctum::actingAs($agent);
    $id = $test->postJson('/api/v1/agent/releves', $surcharges + [
        'identifiant' => '0b7d4c1e-0000-4000-8000-000000000065',
        'latitude' => 5.3600,
        'longitude' => -3.9600,
        'precision_m' => 6,
        'releve_le' => '2026-12-12T09:50:00Z',
        'champs' => ['nom' => 'Pharmacie relevée sur place', 'adresse' => 'Face au marché fictif', 'h24' => false],
    ])->assertCreated()->json('data.id');
    $test->post("/api/v1/agent/releves/{$id}/photos", ['type' => 'facade', 'photo' => UploadedFile::fake()->image('facade.jpg', 640, 480)], ['Accept' => 'application/json'])
        ->assertCreated();

    return $id;
}

/** Relevé déjà validé, écrit directement (reprise de l'existant). */
function releveValide(object $test, Pharmacie $pharmacie, float $lat, float $lng, string $traiteLe, StatutReleve $statut = StatutReleve::Valide): Releve
{
    static $n = 0;
    $n++;

    return Releve::query()->create([
        'identifiant_client' => "reprise-{$n}",
        'agent_id' => creerAgent($test->abidjan)->id,
        'ville_id' => $test->abidjan->id,
        'pharmacie_id' => $pharmacie->id,
        'type' => TypeReleve::MiseAJour,
        'latitude' => $lat,
        'longitude' => $lng,
        'precision_m' => 8,
        'champs' => [],
        'statut' => $statut,
        'releve_le' => $traiteLe,
        'recu_le' => $traiteLe,
        'traite_le' => $traiteLe,
    ]);
}

describe('relevé validé', function (): void {
    it('confirme la position d\'une pharmacie créée par un relevé', function (): void {
        $id = releveSurPlace($this);
        Sanctum::actingAs(creerCompte(Role::Admin));
        $this->postJson("/api/v1/admin/releves/{$id}/valider")->assertOk();

        $pharmacie = Pharmacie::query()->where('nom', 'Pharmacie relevée sur place')->sole();
        expect($pharmacie->position_confirmee_le?->toIso8601ZuluString())->toBe('2026-12-12T10:00:00Z');

        $this->getJson("/api/v1/admin/pharmacies/{$pharmacie->id_public}")->assertOk()
            ->assertJsonPath('data.position_confirmee_le', '2026-12-12T10:00:00Z');
        $this->getJson("/api/v1/pharmacies/{$pharmacie->id_public}")->assertOk()
            ->assertJsonPath('data.position_confirmee', true);
    });

    it('confirme la position d\'une pharmacie importée que l\'agent a relevée', function (): void {
        $importee = creerPharmacie($this->abidjan, ['nom' => 'Pharmacie importée', 'latitude' => 5.3610, 'longitude' => -3.9610]);
        expect($importee->position_confirmee_le)->toBeNull();

        $id = releveSurPlace($this, ['pharmacie' => $importee->id_public]);
        Sanctum::actingAs(creerCompte(Role::EditeurVille, $this->abidjan));
        $this->postJson("/api/v1/admin/releves/{$id}/valider")->assertOk();

        expect($importee->refresh()->position_confirmee_le)->not->toBeNull()
            ->and($importee->lat())->toBe(5.36);
    });
});

describe('ressources publiques', function (): void {
    it('distingue confirmée, approximative et absente dans les listes, la garde et la fiche', function (): void {
        $confirmee = creerPharmacie($this->abidjan, ['nom' => 'Confirmée', 'latitude' => 5.3550, 'longitude' => -3.9700, 'position_confirmee_le' => now()]);
        $approximative = creerPharmacie($this->abidjan, ['nom' => 'Approximative', 'latitude' => 5.3560, 'longitude' => -3.9700]);
        $absente = creerPharmacie($this->abidjan, ['nom' => 'Absente', 'latitude' => null, 'longitude' => null, 'position_confirmee_le' => now()]);

        $proches = collect($this->getJson('/api/v1/pharmacies/proches?lat=5.355&lng=-3.97')->assertOk()->json('data'))->keyBy('nom');
        expect($proches['Confirmée']['position_confirmee'])->toBeTrue()
            ->and($proches['Approximative']['position_confirmee'])->toBeFalse()
            ->and($proches['Approximative']['distance_m'])->toBeInt();

        $tour = TourGarde::query()->create(['ville_id' => $this->abidjan->id, 'debut' => now()->subDay(), 'fin' => now()->addDays(6), 'statut' => StatutTour::Publie]);
        foreach ([$confirmee, $approximative, $absente] as $pharmacie) {
            $tour->gardes()->create(['pharmacie_id' => $pharmacie->id, 'debut' => $tour->debut, 'fin' => $tour->fin]);
        }
        $garde = collect($this->getJson('/api/v1/gardes/en-cours?ville=vi_abj&lat=5.355&lng=-3.97')->assertOk()->json('data.pharmacies'))->keyBy('nom');
        expect($garde['Confirmée']['position_confirmee'])->toBeTrue()
            ->and($garde['Approximative']['position_confirmee'])->toBeFalse()
            ->and($garde['Absente']['position_confirmee'])->toBeFalse();

        $this->getJson("/api/v1/pharmacies/{$absente->id_public}")->assertOk()
            ->assertJsonPath('data.position', null)
            ->assertJsonPath('data.position_confirmee', false);
    });
});

describe('saisie au back-office', function (): void {
    beforeEach(function (): void {
        $this->pharmacie = creerPharmacie($this->abidjan, ['nom' => 'Saisie', 'latitude' => 5.3550, 'longitude' => -3.9700]);
        $this->url = "/api/v1/admin/pharmacies/{$this->pharmacie->id_public}";
    });

    it('confirme, garde la date si les coordonnées ne bougent pas, puis la retire', function (): void {
        Sanctum::actingAs(creerCompte(Role::EditeurVille, $this->abidjan));

        $this->patchJson($this->url, ['position_confirmee' => true])->assertOk()
            ->assertJsonPath('data.position_confirmee_le', '2026-12-12T10:00:00Z');

        // Le formulaire renvoie les mêmes coordonnées : rien ne change.
        $this->travel(1)->hours();
        $this->patchJson($this->url, ['nom' => 'Saisie (renommée)', 'latitude' => 5.355, 'longitude' => -3.97])->assertOk()
            ->assertJsonPath('data.position_confirmee_le', '2026-12-12T10:00:00Z');

        $this->patchJson($this->url, ['position_confirmee' => false])->assertOk()
            ->assertJsonPath('data.position_confirmee_le', null);
    });

    it('journalise qui atteste ou retire la position, et seulement dans ce cas', function (): void {
        $editeur = creerCompte(Role::EditeurVille, $this->abidjan);
        Sanctum::actingAs($editeur);
        Log::spy();

        $this->patchJson($this->url, ['nom' => 'Saisie (renommée)'])->assertOk();
        Log::shouldNotHaveReceived('info', fn (string $message): bool => $message === 'Position de pharmacie attestée par l\'équipe');

        $this->patchJson($this->url, ['position_confirmee' => false])->assertOk();
        Log::shouldHaveReceived('info')->withArgs(fn (string $message, array $contexte = []): bool => $message === 'Position de pharmacie attestée par l\'équipe'
            && $contexte === ['pharmacie' => $this->pharmacie->id_public, 'compte_id' => $editeur->id, 'position_confirmee' => false])->once();
    });

    it('remet la position approximative quand les coordonnées changent sans la case', function (): void {
        $this->pharmacie->update(['position_confirmee_le' => now()->subMonth()]);
        Sanctum::actingAs(creerCompte(Role::Admin));

        $this->patchJson($this->url, ['latitude' => 5.3570])->assertOk()
            ->assertJsonPath('data.position_confirmee_le', null);

        $this->patchJson($this->url, ['latitude' => 5.3580, 'position_confirmee' => true])->assertOk()
            ->assertJsonPath('data.position_confirmee_le', '2026-12-12T10:00:00Z');
    });

    it('crée une fiche approximative, sauf case cochée', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));
        $corps = ['nom' => 'Nouvelle', 'adresse' => 'Rue des Jardins', 'ville' => 'vi_abj', 'latitude' => 5.36, 'longitude' => -3.96];

        $this->postJson('/api/v1/admin/pharmacies', $corps)->assertCreated()->assertJsonPath('data.position_confirmee_le', null);
        $this->postJson('/api/v1/admin/pharmacies', ['nom' => 'Nouvelle 2', 'position_confirmee' => true] + $corps)->assertCreated()
            ->assertJsonPath('data.position_confirmee_le', '2026-12-12T10:00:00Z');
    });

    it('refuse de confirmer une position absente, ou une valeur qui n\'est pas un booléen', function (): void {
        $sansPosition = creerPharmacie($this->abidjan, ['latitude' => null, 'longitude' => null]);
        Sanctum::actingAs(creerCompte(Role::Admin));

        $this->patchJson("/api/v1/admin/pharmacies/{$sansPosition->id_public}", ['position_confirmee' => true])
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_FAILED')
            ->assertJsonPath('error.details.position_confirmee.0', 'Renseignez la position avant de la confirmer.');
        $this->patchJson($this->url, ['position_confirmee' => 'peut-être'])->assertStatus(422)
            ->assertJsonValidationErrors(['position_confirmee'], 'error.details');
        expect($sansPosition->refresh()->position_confirmee_le)->toBeNull();
    });

    it('exige un compte, et la ville de l\'éditeur', function (): void {
        $this->patchJson($this->url, ['position_confirmee' => true])->assertUnauthorized();

        Sanctum::actingAs(creerCompte(Role::EditeurVille, $this->yamoussoukro));
        $this->patchJson($this->url, ['position_confirmee' => true])->assertForbidden();
        $this->patchJson('/api/v1/admin/pharmacies/ph_inconnue', ['position_confirmee' => true])->assertNotFound();
        expect($this->pharmacie->refresh()->position_confirmee_le)->toBeNull();
    });
});

describe('liste de l\'équipe', function (): void {
    it('filtre « confirmée » et « à vérifier sur place », et trie par date de confirmation', function (): void {
        creerPharmacie($this->abidjan, ['nom' => 'B confirmée en novembre', 'position_confirmee_le' => now()->subMonth()]);
        creerPharmacie($this->abidjan, ['nom' => 'A confirmée hier', 'position_confirmee_le' => now()->subDay()]);
        creerPharmacie($this->abidjan, ['nom' => 'C approximative']);
        creerPharmacie($this->abidjan, ['nom' => 'D absente', 'latitude' => null, 'longitude' => null]);
        Sanctum::actingAs(creerCompte(Role::Admin));

        $confirmees = $this->getJson('/api/v1/admin/pharmacies?filter[position_confirmee]=1&sort=-position_confirmee_le')->assertOk()->json('data');
        expect(array_column($confirmees, 'nom'))->toBe(['A confirmée hier', 'B confirmée en novembre']);

        $aVerifier = $this->getJson('/api/v1/admin/pharmacies?filter[position_confirmee]=0')->assertOk()->json('data');
        expect(array_column($aVerifier, 'nom'))->toBe(['C approximative', 'D absente'])
            ->and(array_column($aVerifier, 'position_confirmee_le'))->toBe([null, null]);

        $this->getJson('/api/v1/admin/pharmacies?filter[position_confirmee]=peut-etre')->assertStatus(400)->assertJsonPath('error.code', 'BAD_REQUEST');

        // L'export CSV prend les mêmes filtres que la liste.
        $csv = $this->get('/api/v1/admin/pharmacies/export?filter[position_confirmee]=0', ['Accept' => 'application/json'])->assertOk()->streamedContent();
        expect($csv)->toContain('C approximative')->toContain('D absente')->not->toContain('confirmée hier');
    });
});

describe('imports', function (): void {
    it('l\'import OpenStreetMap ne déplace jamais une position confirmée, et déplace les autres', function (): void {
        $confirmee = creerPharmacie($this->abidjan, ['nom' => 'Pharmacie OSM', 'osm_id' => 'n101', 'latitude' => 5.3550, 'longitude' => -3.9700, 'position_confirmee_le' => '2026-12-01 08:00:00']);
        $approximative = creerPharmacie($this->abidjan, ['nom' => 'Autre OSM', 'osm_id' => 'n102', 'latitude' => 5.3450, 'longitude' => -3.9500]);

        $bilan = app(ImportPharmaciesOsm::class)->importer([
            ['type' => 'node', 'id' => 101, 'lat' => 5.3560, 'lon' => -3.9710, 'tags' => ['amenity' => 'pharmacy', 'name' => 'Pharmacie OSM renommée']],
            ['type' => 'node', 'id' => 102, 'lat' => 5.3460, 'lon' => -3.9510, 'tags' => ['amenity' => 'pharmacy', 'name' => 'Autre OSM']],
        ]);

        expect($bilan)->toMatchArray(['mises_a_jour' => 2, 'positions_confirmees_gardees' => 1])
            ->and($confirmee->refresh()->nom)->toBe('Pharmacie OSM renommée')
            ->and($confirmee->lat())->toBe(5.355)
            ->and($confirmee->position_confirmee_le?->toDateTimeString())->toBe('2026-12-01 08:00:00')
            ->and($approximative->refresh()->lat())->toBe(5.346)
            ->and($approximative->position_confirmee_le)->toBeNull();
    });

    it('l\'import CSV garde une position confirmée, déplace une position approximative', function (): void {
        $confirmee = creerPharmacie($this->abidjan, ['id_public' => 'ph_confirmee', 'nom' => 'Confirmée', 'position_confirmee_le' => '2026-12-01 08:00:00']);
        $approximative = creerPharmacie($this->abidjan, ['id_public' => 'ph_approx', 'nom' => 'Approximative']);
        $intacte = creerPharmacie($this->abidjan, ['id_public' => 'ph_intacte', 'nom' => 'Intacte', 'position_confirmee_le' => '2026-12-01 08:00:00']);
        Sanctum::actingAs(creerCompte(Role::Admin));

        $lignes = $this->post('/api/v1/admin/pharmacies/import', [
            'ville' => 'vi_abj',
            'fichier' => UploadedFile::fake()->createWithContent('pharmacies.csv', "id;nom;adresse;latitude;longitude\nph_confirmee;Confirmée;;5.3700;-3.9500\nph_approx;Approximative;;5.3700;-3.9500\nph_intacte;Intacte;Rue neuve;;\n"),
        ], ['Accept' => 'application/json'])->assertCreated()->json('data.lignes');

        expect($lignes[0]['action'])->toBe('inchangee')
            ->and($lignes[0]['messages'])->toContain('Position confirmée sur place : les coordonnées du fichier sont ignorées.')
            ->and($confirmee->refresh()->lat())->toBe(5.355)
            ->and($confirmee->position_confirmee_le?->toDateTimeString())->toBe('2026-12-01 08:00:00')
            ->and($approximative->refresh()->lat())->toBe(5.37)
            ->and($approximative->position_confirmee_le)->toBeNull()
            ->and($intacte->refresh()->adresse)->toBe('Rue neuve')
            ->and($intacte->position_confirmee_le)->not->toBeNull();
    });
});

describe('reprise de l\'existant : pharmacies:reprendre-positions-confirmees', function (): void {
    beforeEach(function (): void {
        $this->relevee = creerPharmacie($this->abidjan, ['nom' => 'Relevée', 'latitude' => 5.360000, 'longitude' => -3.960000]);
        $this->deplacee = creerPharmacie($this->abidjan, ['nom' => 'Déplacée depuis', 'latitude' => 5.370000, 'longitude' => -3.950000]);
        $this->rejetee = creerPharmacie($this->abidjan, ['nom' => 'Relevé rejeté', 'latitude' => 5.340000, 'longitude' => -3.940000]);
        $this->confirmee = creerPharmacie($this->abidjan, ['nom' => 'Déjà confirmée', 'latitude' => 5.350000, 'longitude' => -3.935000, 'position_confirmee_le' => '2026-12-01 08:00:00']);
        $this->sansPosition = creerPharmacie($this->abidjan, ['nom' => 'Sans position', 'latitude' => null, 'longitude' => null]);

        // 20 m au nord de la fiche (à moins de 30 m) : la plus récente des deux dates l'emporte.
        releveValide($this, $this->relevee, 5.360180, -3.960000, '2026-11-02 09:00:00');
        releveValide($this, $this->relevee, 5.360000, -3.960000, '2026-11-20 15:30:00');
        // Un relevé plus récent, mais à 50 m : il ne compte pas.
        releveValide($this, $this->relevee, 5.360450, -3.960000, '2026-12-01 10:00:00');
        releveValide($this, $this->deplacee, 5.360000, -3.960000, '2026-11-05 09:00:00');
        releveValide($this, $this->rejetee, 5.340000, -3.940000, '2026-11-06 09:00:00', StatutReleve::Rejete);
        releveValide($this, $this->confirmee, 5.350000, -3.935000, '2026-10-01 09:00:00');
        releveValide($this, $this->sansPosition, 5.330000, -3.930000, '2026-11-07 09:00:00');
    });

    it('ne change rien en simulation', function (): void {
        $this->artisan('pharmacies:reprendre-positions-confirmees', ['--simulation' => true])
            ->expectsOutputToContain('simulation')
            ->assertSuccessful();

        expect(Pharmacie::query()->whereNotNull('position_confirmee_le')->pluck('nom')->all())->toBe(['Déjà confirmée']);
    });

    it('date la position du relevé validé le plus récent à moins de 30 m, et se relance sans effet', function (): void {
        $modifieLe = $this->relevee->updated_at;
        $this->travel(1)->hours();

        $this->artisan('pharmacies:reprendre-positions-confirmees')->assertSuccessful();

        expect($this->relevee->refresh()->position_confirmee_le?->toDateTimeString())->toBe('2026-11-20 15:30:00')
            ->and($this->relevee->updated_at->equalTo($modifieLe))->toBeTrue()
            ->and($this->deplacee->refresh()->position_confirmee_le)->toBeNull()
            ->and($this->rejetee->refresh()->position_confirmee_le)->toBeNull()
            ->and($this->confirmee->refresh()->position_confirmee_le?->toDateTimeString())->toBe('2026-12-01 08:00:00')
            ->and($this->sansPosition->refresh()->position_confirmee_le)->toBeNull();

        $this->artisan('pharmacies:reprendre-positions-confirmees')->assertSuccessful();
        expect($this->relevee->refresh()->position_confirmee_le?->toDateTimeString())->toBe('2026-11-20 15:30:00')
            ->and(Pharmacie::query()->whereNotNull('position_confirmee_le')->count())->toBe(2);
    });
});
