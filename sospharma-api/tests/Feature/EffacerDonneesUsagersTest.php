<?php

declare(strict_types=1);

use App\Commun\Securite\Role;
use App\Modules\Releves\Enums\StatutReleve;
use App\Modules\Releves\Models\Releve;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;

/*
| Décision 78 : 12 mois après la décision de l'équipe, la photo d'origine et la position d'un envoi d'usager
| disparaissent ; la fiche publique ne change pas.
*/

beforeEach(function (): void {
    Storage::fake('local');
    Storage::fake('public');
    Http::fake();
    $this->travelTo(now()->parse('2027-01-10T10:00:00Z'));

    $this->abidjan = creerAbidjan();
    $this->fiche = creerPharmacie($this->abidjan, [
        'nom' => 'Pharmacie du Marché (test)', 'latitude' => 5.3600, 'longitude' => -3.9600, 'position_confirmee_le' => null,
    ]);
    $this->jeton = $this->postJson('/api/v1/appareils', ['identifiant_anonyme' => 'usager-effacement-abcdef'])->assertCreated()->json('data.jeton');

    $this->envoyer = function (): string {
        $id = $this->postJson('/api/v1/propositions', [
            'identifiant' => 'effacement-000001', 'pharmacie' => $this->fiche->id_public,
            'latitude' => 5.3612, 'longitude' => -3.96, 'gps_latitude' => 5.3612, 'gps_longitude' => -3.96,
            'precision_m' => 9, 'releve_le' => '2027-01-10T09:58:00Z', 'position_simulee' => true, 'adresse' => 'Face au marché',
        ], ['X-Device-Token' => $this->jeton])->assertCreated()->json('data.id');
        $this->post("/api/v1/propositions/{$id}/photo", ['photo' => UploadedFile::fake()->image('facade.jpg', 640, 480)], [
            'Accept' => 'application/json', 'X-Device-Token' => $this->jeton,
        ])->assertCreated();

        return $id;
    };
    $this->traiter = function (string $action, array $corps = []): string {
        $id = ($this->envoyer)();
        Sanctum::actingAs(creerCompte(Role::Admin));
        $this->postJson("/api/v1/admin/releves/{$id}/{$action}", $corps)->assertOk();

        return $id;
    };
});

it('efface photo d\'origine et position après 12 mois, sans toucher à la fiche', function (): void {
    $id = ($this->traiter)('valider');
    $fiche = $this->fiche->refresh()->getAttributes();
    $publiques = Storage::disk('public')->allFiles();
    expect($publiques)->not->toBeEmpty()->and(Storage::disk('local')->allFiles('releves'))->toHaveCount(1);

    $this->travelTo(now()->parse('2028-01-10T09:59:00Z'));
    $this->artisan('releves:effacer-donnees-usagers')->assertSuccessful();
    expect(Storage::disk('local')->allFiles('releves'))->toHaveCount(1);

    $this->travelTo(now()->parse('2028-01-10T10:01:00Z'));
    $this->artisan('releves:effacer-donnees-usagers', ['--simulation' => true])->expectsOutputToContain('1 envoi(s)')->assertSuccessful();
    expect(Storage::disk('local')->allFiles('releves'))->toHaveCount(1);

    $this->artisan('releves:effacer-donnees-usagers')->expectsOutputToContain('1 envoi(s) d\'usagers effacé(s), 0 échec(s)')->assertSuccessful();
    $releve = Releve::query()->sole();
    expect(Storage::disk('local')->allFiles('releves'))->toBe([])
        ->and($releve->photos)->toHaveCount(0)
        ->and($releve->only(['latitude', 'longitude', 'precision_m', 'ajustement_m', 'ecart_fiche_m', 'position_simulee']))->each->toBeNull()
        ->and($releve->champs)->toBe(['adresse' => 'Face au marché'])
        ->and(Storage::disk('public')->allFiles())->toBe($publiques)
        ->and($this->fiche->refresh()->getAttributes())->toBe($fiche);

    // Le relevé reste lisible par l'équipe et par l'usager.
    Sanctum::actingAs(creerCompte(Role::Admin));
    $detail = $this->getJson("/api/v1/admin/releves/{$id}")->assertOk()
        ->assertJsonPath('data.position', null)->assertJsonPath('data.precision_m', null)
        ->assertJsonPath('data.photos', [])->assertJsonPath('data.alertes', [])->assertJsonPath('data.doublons', [])
        ->assertJsonPath('data.donnees_effacees_le', '2028-01-10T10:01:00Z')->json('data');
    expect(array_column($detail['comparaison'], 'champ'))->toBe(['adresse']);
    $this->getJson('/api/v1/admin/releves?filter[statut]=valide')->assertOk()->assertJsonPath('data.0.alertes', []);
    $this->getJson('/api/v1/propositions', ['X-Device-Token' => $this->jeton])->assertOk()
        ->assertJsonPath('data.0.statut', 'en_ligne')->assertJsonPath('data.0.photo_facade_recue', true);

    $this->artisan('releves:effacer-donnees-usagers')->expectsOutputToContain('0 envoi(s)')->assertSuccessful();
});

it('efface aussi un envoi rejeté', function (): void {
    ($this->traiter)('rejeter', ['commentaire' => 'Photo floue']);
    $this->travel(13)->months();

    $this->artisan('releves:effacer-donnees-usagers')->assertSuccessful();
    expect(Storage::disk('local')->allFiles('releves'))->toBe([])
        ->and(Releve::query()->sole()->commentaire)->toBe('Photo floue');
});

it('laisse un envoi pas encore traité et le relevé d\'un agent', function (array $attributs): void {
    ($this->envoyer)();
    Releve::query()->update($attributs);
    $this->travel(24)->months();

    $this->artisan('releves:effacer-donnees-usagers')->assertSuccessful();
    expect(Storage::disk('local')->allFiles('releves'))->toHaveCount(1)
        ->and(Releve::query()->sole()->latitude)->not->toBeNull();
})->with([
    'pas traité' => [[]],
    'agent' => [['origine' => 'agent', 'statut' => StatutReleve::Valide->value, 'traite_le' => '2027-01-10 10:00:00']],
]);

it('garde le relevé à effacer si le fichier résiste', function (): void {
    ($this->traiter)('rejeter', ['commentaire' => 'Photo floue']);
    $this->travel(13)->months();
    $disque = Mockery::mock(Storage::disk('local'))->makePartial();
    $disque->shouldReceive('deleteDirectory')->andReturnFalse();
    Storage::set('local', $disque);

    $this->artisan('releves:effacer-donnees-usagers')->expectsOutputToContain('1 échec(s)')->assertFailed();
    $releve = Releve::query()->sole();
    expect($releve->donnees_effacees_le)->toBeNull()->and($releve->photos)->toHaveCount(1);
});

it('la reprise des positions confirmées ignore une position effacée', function (): void {
    ($this->traiter)('valider');
    $this->fiche->refresh()->update(['latitude' => 0.0001, 'longitude' => 0.0001, 'position_confirmee_le' => null]);
    $this->travel(13)->months();
    $this->artisan('releves:effacer-donnees-usagers')->assertSuccessful();

    $this->artisan('pharmacies:reprendre-positions-confirmees')->assertSuccessful();
    expect($this->fiche->refresh()->position_confirmee_le)->toBeNull();
});

it('est planifiée chaque jour', function (): void {
    $this->artisan('schedule:list')->expectsOutputToContain('releves:effacer-donnees-usagers')->assertSuccessful();
});
