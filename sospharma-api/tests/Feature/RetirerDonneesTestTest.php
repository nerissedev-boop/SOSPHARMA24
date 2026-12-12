<?php

declare(strict_types=1);

use App\Commun\Securite\Role;
use App\Modules\Comptes\Models\User;
use App\Modules\Gardes\Enums\StatutTour;
use App\Modules\Gardes\Models\TourGarde;
use App\Modules\Notifications\Models\Appareil;
use App\Modules\Pharmacies\Models\Assurance;
use App\Modules\Pharmacies\Models\Pharmacie;
use App\Modules\Releves\Enums\StatutReleve;
use App\Modules\Releves\Enums\TypeReleve;
use App\Modules\Releves\Models\Releve;
use App\Modules\Territoire\Models\Ville;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

/*
| donnees:retirer-test (décision 67) : la base est remplie par les vrais seeders de test,
| puis mêlée de données réelles liées à elles. Seules les données marquées partent ;
| une donnée réelle garde tout, sauf son lien vers une donnée de test.
*/

beforeEach(function (): void {
    Storage::fake('public');
    $this->travelTo(now()->parse('2026-12-12T10:00:00Z'));
    // L'adresse de l'admin de test vient du .env : elle peut ne pas finir par @sospharma.test.
    config(['sospharma.seed.mot_de_passe' => 'Mot-de-passe-seed-1', 'sospharma.seed.admin_email' => 'admin.essai@exemple.ci']);
    $this->seed(DatabaseSeeder::class);

    $abidjan = Ville::query()->where('id_public', 'vi_abj')->sole();
    $test = fn (string $id): Pharmacie => Pharmacie::query()->where('id_public', $id)->sole();
    $this->cmu = Assurance::query()->where('slug', 'cmu')->sole();
    $fictive = Assurance::query()->where('id_public', 'as_test_muta')->sole();

    // Une vraie pharmacie qui accepte la CMU… et, par erreur, une assurance fictive.
    $this->reelle = creerPharmacie($abidjan, ['nom' => 'Pharmacie du Marché', 'latitude' => 5.36, 'longitude' => -3.96]);
    lierAssurances($this->reelle, $this->cmu, $fictive);

    // Un vrai téléphone : favori sur une pharmacie de test et assurance fictive dans son profil.
    $this->appareil = Appareil::query()->create(['identifiant_anonyme' => 'appareil-reel-0001', 'jeton_hash' => Appareil::hacherJeton('dev_reel'), 'actif' => true, 'notification_garde' => true]);
    foreach ([$test('ph_test02')->id, $this->reelle->id] as $pharmacieId) {
        DB::table('favoris')->insert(['appareil_id' => $this->appareil->id, 'pharmacie_id' => $pharmacieId, 'created_at' => now(), 'updated_at' => now()]);
    }
    foreach ([$fictive->id, $this->cmu->id] as $assuranceId) {
        DB::table('appareil_assurances')->insert(['appareil_id' => $this->appareil->id, 'assurance_id' => $assuranceId, 'created_at' => now(), 'updated_at' => now()]);
    }

    // Un vrai tour avec une pharmacie de test, et un tour qui n'avait que des pharmacies de test.
    $this->tourMixte = TourGarde::query()->create(['ville_id' => $abidjan->id, 'debut' => now()->addWeek(), 'fin' => now()->addWeeks(2), 'statut' => StatutTour::Brouillon]);
    foreach ([$this->reelle, $test('ph_test03')] as $pharmacie) {
        $this->tourMixte->gardes()->create(['pharmacie_id' => $pharmacie->id, 'debut' => $this->tourMixte->debut, 'fin' => $this->tourMixte->fin]);
    }
    $this->tourDeTest = TourGarde::query()->create(['ville_id' => $abidjan->id, 'debut' => now()->addWeeks(2), 'fin' => now()->addWeeks(3), 'statut' => StatutTour::Brouillon]);
    $this->tourDeTest->gardes()->create(['pharmacie_id' => $test('ph_test05')->id, 'debut' => $this->tourDeTest->debut, 'fin' => $this->tourDeTest->fin]);

    DB::table('signalements')->insert(['id_public' => 'sg_essai', 'pharmacie_id' => $test('ph_test04')->id, 'motif' => 'fermee', 'appareil_id' => $this->appareil->id, 'statut' => 'nouveau', 'created_at' => now(), 'updated_at' => now()]);

    // Relevés : l'agent de test en a fait un (son compte est gardé, désactivé) ; un vrai agent en a fait un sur une pharmacie de test.
    $agentTest = User::query()->where('email', 'agent.abidjan@sospharma.test')->sole();
    $this->vraiAgent = creerAgent($abidjan);
    $this->vraiAgent->update(['email' => 'kouadio.agent@exemple.ci', 'nom' => 'Kouadio']);
    foreach ([[$agentTest, 'ph_test06', 'r1'], [$this->vraiAgent, 'ph_test07', 'r2']] as [$agent, $pharmacie, $identifiant]) {
        Releve::query()->create([
            'identifiant_client' => $identifiant, 'agent_id' => $agent->id, 'ville_id' => $abidjan->id, 'pharmacie_id' => $test($pharmacie)->id,
            'type' => TypeReleve::MiseAJour, 'latitude' => 5.36, 'longitude' => -3.96, 'precision_m' => 8, 'champs' => [],
            'statut' => StatutReleve::Valide, 'releve_le' => now(), 'recu_le' => now(), 'traite_le' => now(),
        ]);
    }

    Storage::disk('public')->put('pharmacies/facades/ph_test08.jpg', 'jpeg');
    $test('ph_test08')->update(['photo_facade' => 'pharmacies/facades/ph_test08.jpg']);
    $this->adminTest = User::query()->where('email', 'admin.essai@exemple.ci')->sole();
    $this->adminTest->createToken('back-office');
    $agentTest->createToken('app-agent');
});

/** Instantané des volumes, pour vérifier qu'une simulation n'écrit rien. */
function volumesBase(): array
{
    return collect(['pharmacies', 'assurances', 'pharmacie_assurances', 'appareil_assurances', 'favoris', 'gardes', 'tours_garde', 'signalements', 'users', 'personal_access_tokens', 'releves'])
        ->mapWithKeys(fn (string $table): array => [$table => DB::table($table)->count()])->all();
}

it('ne change rien en simulation et montre ce qui serait retiré', function (): void {
    $avant = volumesBase();

    $this->artisan('donnees:retirer-test', ['--simulation' => true])
        ->expectsOutputToContain('Simulation')
        ->expectsOutputToContain('Pharmacie Alpha (test)')
        ->expectsOutputToContain('editeur.abidjan@sospharma.test')
        ->expectsOutputToContain('Pharmacie du Marché')
        ->assertSuccessful();

    expect(volumesBase())->toBe($avant);
    Storage::disk('public')->assertExists('pharmacies/facades/ph_test08.jpg');
});

it('refuse sans confirmation', function (): void {
    $avant = volumesBase();

    $this->artisan('donnees:retirer-test')
        ->expectsConfirmation('Retirer définitivement ces données de test ?', 'no')
        ->expectsOutputToContain('Rien n\'a été retiré.')
        ->assertFailed();

    expect(volumesBase())->toBe($avant);
});

it('retire les données de test, garde les données réelles et ne retire que leurs liens', function (): void {
    Log::spy();

    $this->artisan('donnees:retirer-test')
        ->expectsConfirmation('Retirer définitivement ces données de test ?', 'yes')
        ->assertSuccessful();

    // Données de test parties.
    expect(Pharmacie::query()->where('id_public', 'like', 'ph_test%')->count())->toBe(0)
        ->and(Assurance::query()->where('id_public', 'like', 'as_test%')->count())->toBe(0)
        ->and(TourGarde::query()->where('id_public', 'tg_test_semaine')->exists())->toBeFalse()
        ->and(TourGarde::query()->whereKey($this->tourDeTest->id)->exists())->toBeFalse()
        ->and(DB::table('signalements')->count())->toBe(0)
        ->and(User::query()->whereKey($this->adminTest->id)->exists())->toBeFalse()
        ->and(User::query()->where('email', 'like', '%@sospharma.test')->pluck('email')->all())->toBe(['agent.abidjan@sospharma.test']);
    Storage::disk('public')->assertMissing('pharmacies/facades/ph_test08.jpg');

    // Données réelles intactes, liens de test retirés.
    $agentTest = User::query()->where('email', 'agent.abidjan@sospharma.test')->sole();
    expect($agentTest->actif)->toBeFalse()
        ->and($agentTest->tokens()->count())->toBe(0)
        ->and(Assurance::query()->whereIn('slug', ['cmu', 'mugef-ci'])->count())->toBe(2)
        ->and($this->reelle->refresh()->assurances->pluck('slug')->all())->toBe(['cmu'])
        ->and(Appareil::query()->whereKey($this->appareil->id)->exists())->toBeTrue()
        ->and(DB::table('favoris')->pluck('pharmacie_id')->all())->toBe([$this->reelle->id])
        ->and(DB::table('appareil_assurances')->pluck('assurance_id')->all())->toBe([$this->cmu->id])
        ->and($this->tourMixte->refresh()->gardes()->pluck('pharmacie_id')->all())->toBe([$this->reelle->id])
        ->and(User::query()->whereKey($this->vraiAgent->id)->value('actif'))->toBeTrue()
        ->and(Releve::query()->where('identifiant_client', 'r2')->sole()->pharmacie_id)->toBeNull()
        ->and(Releve::query()->count())->toBe(2);

    Log::shouldHaveReceived('warning')->withArgs(fn (string $message, array $contexte = []): bool => $message === 'Données de test retirées'
        && $contexte['tables']['pharmacies'] === 20
        && $contexte['tables']['assurances'] === 5
        && $contexte['liens_reels']['Pharmacies réelles : assurance fictive retirée'] === 1
        && $contexte['comptes_desactives'] === 1)->once();

    // Idempotente : la deuxième fois, il n'y a plus rien.
    $this->artisan('donnees:retirer-test', ['--force' => true])
        ->expectsOutputToContain('Aucune donnée de test dans la base.')
        ->assertSuccessful();
});

it('ne prend pour l\'admin de test qu\'un compte au nom donné par le seeder', function (): void {
    // Sur le serveur, SEED_ADMIN_EMAIL pourrait désigner l'adresse d'un vrai responsable.
    $vrai = creerCompte(Role::Admin, null, ['email' => 'direction@exemple.ci', 'nom' => 'Awa Koné']);
    config(['sospharma.seed.admin_email' => 'direction@exemple.ci']);

    $this->artisan('donnees:retirer-test', ['--force' => true])->assertSuccessful();

    expect(User::query()->whereKey($vrai->id)->exists())->toBeTrue()
        ->and(User::query()->whereKey($this->adminTest->id)->exists())->toBeTrue();
});
