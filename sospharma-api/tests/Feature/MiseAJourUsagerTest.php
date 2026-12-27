<?php

declare(strict_types=1);

use App\Commun\Securite\Role;
use App\Modules\Pharmacies\Models\Pharmacie;
use App\Modules\Releves\Enums\StatutReleve;
use App\Modules\Releves\Enums\TypeReleve;
use App\Modules\Releves\Models\Releve;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

/*
| Mise à jour d'une fiche par un usager (décision 77) : façade prise sur place, adresse et horaires facultatifs,
| jamais le téléphone ; l'équipe retient tout ou partie.
*/

beforeEach(function (): void {
    Storage::fake('local');
    Storage::fake('public');
    Http::fake(['*' => Http::response(['data' => [['status' => 'ok', 'id' => 'ticket-1']]])]);
    $this->travelTo(now()->parse('2026-12-26T10:00:00Z'));

    $this->abidjan = creerAbidjan(); // Cocody : 5.330–5.380, -4.010 – -3.930
    $this->yamoussoukro = creerVille($this->abidjan->pays, 'Yamoussoukro');
    creerZone($this->yamoussoukro, 'Yamoussoukro centre', [6.780, 6.860, -5.320, -5.230]);

    $this->fiche = creerPharmacie($this->abidjan, [
        'nom' => 'Pharmacie du Marché (test)', 'adresse' => 'Ancienne adresse', 'telephone' => '+2250000000111',
        'latitude' => 5.3600, 'longitude' => -3.9600, 'position_confirmee_le' => '2026-12-01 08:00:00', 'verifiee_le' => '2026-12-01 08:00:00',
    ], [['jour' => 1, 'ouverture' => '08:00', 'fermeture' => '18:00']]);
    $this->jeton = telephoneUsager($this, 'ExponentPushToken[usager-test]');
    config(['sospharma.limites.propositions_par_jour' => 20]);
});

const PLAGES_PROPOSEES = [
    ['jour' => 1, 'ouverture' => '07:30', 'fermeture' => '20:00'],
    ['jour' => 6, 'ouverture' => '08:00', 'fermeture' => '13:00'],
];

function telephoneUsager(object $test, ?string $jetonExpo = null): string
{
    return $test->postJson('/api/v1/appareils', array_filter([
        'identifiant_anonyme' => 'usager-'.random_int(100000, 999999).'-abcdef',
        'jeton_expo' => $jetonExpo,
    ]))->assertCreated()->json('data.jeton');
}

/** Mise à jour envoyée à $metres au nord de $depuis (la fiche confirmée par défaut), GPS et repère confondus. */
function mettreAJourFiche(object $test, array $surcharges = [], int $metres = 5, ?string $jeton = null): TestResponse
{
    $lat = round(5.3600 + rad2deg($metres / 6_371_000), 6);
    $corps = array_replace([
        'identifiant' => 'maj-'.random_int(100000000, 999999999),
        'pharmacie' => $test->fiche->id_public,
        'latitude' => $lat, 'longitude' => -3.9600, 'gps_latitude' => $lat, 'gps_longitude' => -3.9600,
        'precision_m' => 9,
        'releve_le' => '2026-12-26T09:58:00Z',
    ], $surcharges);

    return $test->postJson('/api/v1/propositions', $corps, ['X-Device-Token' => $jeton ?? $test->jeton]);
}

function envoyerFacadeUsager(object $test, string $id, ?string $jeton = null): TestResponse
{
    return $test->post("/api/v1/propositions/{$id}/photo", ['photo' => UploadedFile::fake()->image('facade.jpg', 640, 480)], [
        'Accept' => 'application/json', 'X-Device-Token' => $jeton ?? $test->jeton,
    ]);
}

/** Mise à jour prête à valider, façade reçue ; renvoie son identifiant public. */
function miseAJourRecue(object $test, array $surcharges = [], int $metres = 5): string
{
    $id = mettreAJourFiche($test, $surcharges, $metres)->assertCreated()->json('data.id');
    envoyerFacadeUsager($test, $id)->assertCreated();

    return $id;
}

describe('envoi', function (): void {
    it('accepte la façade seule, sous le nom de la fiche', function (): void {
        $id = miseAJourRecue($this);

        $this->getJson('/api/v1/propositions', ['X-Device-Token' => $this->jeton])->assertOk()
            ->assertJsonPath('data.0.id', $id)
            ->assertJsonPath('data.0.type', 'mise_a_jour')
            ->assertJsonPath('data.0.nom', 'Pharmacie du Marché (test)')
            ->assertJsonPath('data.0.statut', 'en_verification')
            ->assertJsonPath('data.0.pharmacie_id', null)
            ->assertJsonPath('data.0.photo_facade_recue', true);

        $releve = Releve::query()->sole();
        expect($releve->type)->toBe(TypeReleve::MiseAJour)
            ->and($releve->pharmacie_id)->toBe($this->fiche->id)
            ->and($releve->ville_id)->toBe($this->abidjan->id)
            ->and($releve->champs)->toBe([])
            ->and($releve->ecart_fiche_m)->toBe(5)
            ->and($releve->position_simulee)->toBeNull();
    });

    it('garde l\'adresse et les horaires proposés sans toucher à la fiche', function (): void {
        mettreAJourFiche($this, ['adresse' => 'Face au marché, porte bleue', 'horaires' => PLAGES_PROPOSEES])
            ->assertCreated()->assertJsonPath('data.type', 'mise_a_jour')->assertJsonPath('data.nom', 'Pharmacie du Marché (test)');

        expect(Releve::query()->sole()->champs)->toBe(['adresse' => 'Face au marché, porte bleue', 'horaires' => PLAGES_PROPOSEES])
            ->and($this->fiche->refresh()->adresse)->toBe('Ancienne adresse')
            ->and($this->fiche->horaires)->toHaveCount(1);
    });

    it('refuse un champ interdit ou mal formé dans une mise à jour', function (array $champ, string $detail): void {
        mettreAJourFiche($this, $champ)->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_FAILED')
            ->assertJsonStructure(['error' => ['details' => [$detail]]]);
        expect(Releve::query()->count())->toBe(0);
    })->with([
        'nom' => [['nom' => 'Autre nom'], 'nom'],
        'téléphone' => [['telephone' => '+2250000000999'], 'telephone'],
        'doublons écartés' => [['doublons_ecartes' => ['ph_abc']], 'doublons_ecartes'],
        'horaires vides' => [['horaires' => []], 'horaires'],
        'jour inconnu' => [['horaires' => [['jour' => 7, 'ouverture' => '08:00', 'fermeture' => '18:00']]], 'horaires.0.jour'],
        'heure mal écrite' => [['horaires' => [['jour' => 1, 'ouverture' => '8h', 'fermeture' => '18:00']]], 'horaires.0.ouverture'],
        'plus de 28 plages' => [['horaires' => array_fill(0, 29, ['jour' => 1, 'ouverture' => '08:00', 'fermeture' => '18:00'])], 'horaires'],
        'adresse trop courte' => [['adresse' => 'x'], 'adresse'],
        'position trop imprécise' => [['precision_m' => 31], 'precision_m'],
        'repère à plus de 100 m du GPS' => [['gps_latitude' => 5.3620], 'latitude'],
    ]);

    it('refuse une fiche inconnue ou désactivée', function (): void {
        mettreAJourFiche($this, ['pharmacie' => 'ph_inconnue'])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['pharmacie']]]);

        $this->fiche->update(['actif' => false]);
        mettreAJourFiche($this)->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['pharmacie']]]);
    });

    it('exige un appareil reconnu', function (): void {
        mettreAJourFiche($this, jeton: 'jeton-inconnu')->assertUnauthorized();
        expect(Releve::query()->count())->toBe(0);
    });

    it('laisse la proposition d\'une pharmacie manquante inchangée, sans adresse ni horaires', function (): void {
        $creation = ['pharmacie' => null, 'nom' => 'Pharmacie manquante (test)', 'telephone' => '+2250000000123', 'position_simulee' => true];

        mettreAJourFiche($this, ['nom' => null] + $creation)->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['nom']]]);
        mettreAJourFiche($this, $creation + ['adresse' => 'Face au marché', 'horaires' => PLAGES_PROPOSEES])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['adresse', 'horaires']]]);

        mettreAJourFiche($this, $creation)->assertCreated()
            ->assertJsonPath('data.type', 'creation')->assertJsonPath('data.nom', 'Pharmacie manquante (test)');
        $releve = Releve::query()->sole();
        expect($releve->champs)->toBe(['nom' => 'Pharmacie manquante (test)', 'telephone' => '+2250000000123'])
            ->and($releve->pharmacie_id)->toBeNull()
            ->and($releve->ecart_fiche_m)->toBeNull()
            ->and($releve->position_simulee)->toBeTrue();
    });

    it('accepte 30 envois par adresse IP, tous appareils confondus', function (): void {
        for ($i = 1; $i <= 30; $i++) {
            mettreAJourFiche($this, jeton: $i <= 15 ? $this->jeton : $autre ??= telephoneUsager($this))->assertCreated();
        }
        mettreAJourFiche($this, jeton: $autre)->assertStatus(429)->assertJsonPath('error.code', 'TOO_MANY_REQUESTS');
    });
});

describe('distance entre la photo et la fiche', function (): void {
    /** @return list<string> alertes vues par l'équipe, dans la liste */
    function alertesDeLaFile(object $test): array
    {
        Sanctum::actingAs(creerCompte(Role::Admin));

        return $test->getJson('/api/v1/admin/releves')->assertOk()->json('data.0.alertes');
    }

    it('position confirmée : refuse 250 m, alerte à 150 m, rien à 100 m', function (): void {
        $refus = mettreAJourFiche($this, metres: 250)->assertStatus(422)->assertJsonPath('error.code', 'VALIDATION_FAILED')->json('error.details.latitude.0');
        expect($refus)->toContain('250 m')->toContain('reprenez la photo');

        mettreAJourFiche($this, metres: 150)->assertCreated();
        expect(Releve::query()->sole()->ecart_fiche_m)->toBe(150)
            ->and(alertesDeLaFile($this))->toBe(['photo_loin']);

        Releve::query()->delete();
        mettreAJourFiche($this, metres: 100)->assertCreated();
        expect(alertesDeLaFile($this))->toBe([]);
    });

    it('position approximative : alerte à 640 m, refuse au-delà de 2 km', function (): void {
        $this->fiche->update(['position_confirmee_le' => null]);

        $refus = mettreAJourFiche($this, metres: 2100)->assertStatus(422)->json('error.details.latitude.0');
        expect($refus)->toContain('2,1 km');

        mettreAJourFiche($this, metres: 640)->assertCreated();
        expect(Releve::query()->sole()->ecart_fiche_m)->toBe(640)
            ->and(alertesDeLaFile($this))->toBe(['photo_loin']);
    });

    it('fiche sans position : accepte la même ville avec une alerte, refuse une autre ville', function (): void {
        $this->fiche->update(['latitude' => null, 'longitude' => null]);
        $yamoussoukro = ['latitude' => 6.82, 'longitude' => -5.27, 'gps_latitude' => 6.82, 'gps_longitude' => -5.27];

        $refus = mettreAJourFiche($this, $yamoussoukro)->assertStatus(422)->json('error.details.latitude.0');
        expect($refus)->toContain('Yamoussoukro')->toContain('Abidjan');

        mettreAJourFiche($this)->assertCreated();
        expect(Releve::query()->sole()->ecart_fiche_m)->toBeNull()
            ->and(alertesDeLaFile($this))->toBe(['position_fiche_absente']);
    });

    it('hors de toute commune : jamais un refus, une alerte', function (): void {
        // Le nord de Cocody s'arrête à 5.380 : la fiche est au bord, la photo juste dehors.
        $bord = creerPharmacie($this->abidjan, ['nom' => 'Au bord', 'latitude' => 5.3799, 'longitude' => -3.9600]);
        $dehors = ['latitude' => 5.3803, 'longitude' => -3.96, 'gps_latitude' => 5.3803, 'gps_longitude' => -3.96];
        mettreAJourFiche($this, ['pharmacie' => $bord->id_public, 'position_simulee' => true] + $dehors)->assertCreated();
        expect(alertesDeLaFile($this))->toBe(['hors_zone', 'position_simulee']);

        $bord->update(['latitude' => null, 'longitude' => null]);
        Releve::query()->delete();
        mettreAJourFiche($this, ['pharmacie' => $bord->id_public] + $dehors)->assertCreated();
        expect(alertesDeLaFile($this))->toBe(['position_fiche_absente', 'hors_zone']);
    });
});

describe('renvois et conflits', function (): void {
    it('reste idempotente, puis refuse une seconde mise à jour en vérification', function (): void {
        $id = mettreAJourFiche($this, ['identifiant' => 'maj-identique-01'])->assertCreated()->json('data.id');
        // Façade pas encore reçue : rien ne bloque un nouvel essai.
        mettreAJourFiche($this, ['identifiant' => 'maj-autre-essai'])->assertCreated();
        envoyerFacadeUsager($this, $id)->assertCreated();

        mettreAJourFiche($this, ['identifiant' => 'maj-identique-01'])->assertOk()
            ->assertJsonPath('data.id', $id)->assertJsonPath('meta.deja_recu', true)
            ->assertJsonPath('data.nom', 'Pharmacie du Marché (test)');
        mettreAJourFiche($this)->assertStatus(409)->assertJsonPath('error.code', 'CONFLICT')
            ->assertJsonPath('error.message', 'Votre mise à jour de cette fiche est déjà en vérification.');

        // Un autre téléphone, ou une autre fiche, n'est pas concerné ; une fois traitée non plus.
        mettreAJourFiche($this, jeton: telephoneUsager($this))->assertCreated();
        mettreAJourFiche($this, ['pharmacie' => creerPharmacie($this->abidjan, ['latitude' => 5.3601, 'longitude' => -3.96])->id_public])->assertCreated();
        Releve::query()->where('id_public', $id)->update(['statut' => StatutReleve::Rejete->value]);
        mettreAJourFiche($this)->assertCreated();
    });

    it('ne remplace pas une façade déjà reçue', function (): void {
        $id = miseAJourRecue($this);
        $chemin = Releve::query()->sole()->photos->sole()->chemin;

        envoyerFacadeUsager($this, $id)->assertStatus(409)->assertJsonPath('error.code', 'CONFLICT');

        expect(Releve::query()->sole()->photos->sole()->chemin)->toBe($chemin)
            ->and(Storage::disk('local')->allFiles('releves'))->toBe([$chemin]);
    });
});

describe('file de l\'équipe', function (): void {
    it('donne le nom de la fiche, l\'écart, la comparaison et les autres relevés à traiter', function (): void {
        $premier = miseAJourRecue($this, ['adresse' => 'Face au marché', 'position_simulee' => false], 150);
        $this->travel(1)->minutes();
        $second = mettreAJourFiche($this, jeton: telephoneUsager($this))->assertCreated()->json('data.id');

        Sanctum::actingAs(creerCompte(Role::EditeurVille, $this->abidjan));
        $this->getJson('/api/v1/admin/releves?sort=recu_le')->assertOk()
            ->assertJsonPath('data.0.id', $premier)
            ->assertJsonPath('data.0.pharmacie_nom', 'Pharmacie du Marché (test)')
            ->assertJsonPath('data.0.ecart_fiche_m', 150)
            ->assertJsonPath('data.0.position_simulee', false)
            ->assertJsonPath('data.0.champs_ecartes', [])
            ->assertJsonPath('data.0.alertes', ['photo_loin'])
            ->assertJsonMissingPath('data.0.autres_en_attente');

        $detail = $this->getJson("/api/v1/admin/releves/{$premier}")->assertOk()
            ->assertJsonPath('data.alertes', ['photo_loin', 'autres_en_attente'])
            ->assertJsonPath('data.autres_en_attente', [['id' => $second, 'origine' => 'public', 'releve_le' => '2026-12-26T09:58:00Z']])
            ->json('data');
        $comparaison = collect($detail['comparaison'])->keyBy('champ');
        expect($comparaison['adresse'])->toMatchArray(['avant' => 'Ancienne adresse', 'apres' => 'Face au marché', 'modifie' => true])
            ->and($comparaison['position']['ecart_m'])->toBe(150);
    });

    it('lit les noms des fiches et les zones en un nombre de requêtes fixe', function (): void {
        $compter = function (): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->getJson('/api/v1/admin/releves?filter[type]=mise_a_jour')->assertOk();
            DB::disableQueryLog();

            return collect(DB::getQueryLog())->filter(fn (array $q): bool => preg_match('/from "(pharmacies|zones|horaires)"/', $q['query']) === 1)->count();
        };
        $envoyer = fn (int $n) => collect(range(1, $n))->each(fn () => mettreAJourFiche($this, [
            'pharmacie' => creerPharmacie($this->abidjan, ['latitude' => 5.36, 'longitude' => -3.96])->id_public,
        ])->assertCreated());

        $admin = creerCompte(Role::Admin);
        $envoyer(1);
        Sanctum::actingAs($admin);
        $compter(); // le contour des communes entre dans le cache
        $pourUn = $compter();
        $envoyer(5);

        expect($compter())->toBe($pourUn)->and($pourUn)->toBeLessThanOrEqual(3);
    });

    it('est fermée à l\'éditeur d\'une autre ville, à l\'agent et sans compte', function (): void {
        $id = miseAJourRecue($this);
        $valider = fn () => $this->postJson("/api/v1/admin/releves/{$id}/valider", ['ecarter' => ['position']]);

        $valider()->assertUnauthorized();

        Sanctum::actingAs(creerCompte(Role::EditeurVille, $this->yamoussoukro));
        $this->getJson('/api/v1/admin/releves')->assertOk()->assertJsonPath('meta.pagination.total', 0);
        $this->getJson("/api/v1/admin/releves/{$id}")->assertForbidden();
        $valider()->assertForbidden();

        Sanctum::actingAs(creerAgent($this->abidjan));
        $valider()->assertForbidden();
        expect(Releve::query()->sole()->statut)->toBe(StatutReleve::Envoye);
    });
});

describe('validation', function (): void {
    beforeEach(function (): void {
        $this->ancienneFacade = 'pharmacies/facades/ancienne.jpg';
        Storage::disk('public')->put($this->ancienneFacade, 'ancienne');
        $this->fiche->update(['photo_facade' => $this->ancienneFacade]);
        $this->recue = fn (array $champs = []): string => tap(miseAJourRecue($this, $champs, 50), fn () => Sanctum::actingAs(creerCompte(Role::EditeurVille, $this->abidjan)));
        $this->valider = fn (string $id, array $corps = []) => $this->postJson("/api/v1/admin/releves/{$id}/valider", $corps);
        $this->toutProposer = ['adresse' => 'Face au marché, porte bleue', 'horaires' => PLAGES_PROPOSEES];
    });

    it('sans « ecarter », publie tout, garde le téléphone et prévient l\'usager', function (): void {
        $id = ($this->recue)($this->toutProposer);
        ($this->valider)($id)->assertOk()->assertJsonPath('data.statut', 'valide')->assertJsonPath('data.champs_ecartes', [])
            ->assertJsonPath('data.pharmacie_nom', 'Pharmacie du Marché (test)');

        $fiche = $this->fiche->refresh();
        expect($fiche->adresse)->toBe('Face au marché, porte bleue')
            ->and($fiche->nom)->toBe('Pharmacie du Marché (test)')
            ->and($fiche->telephone)->toBe('+2250000000111')
            ->and($fiche->horaires->map->enPlage()->all())->toBe(PLAGES_PROPOSEES)
            ->and($fiche->lat())->toBe(5.36045)
            ->and($fiche->position_confirmee_le?->toIso8601ZuluString())->toBe('2026-12-26T10:00:00Z')
            ->and($fiche->verifiee_le?->toIso8601ZuluString())->toBe('2026-12-26T10:00:00Z')
            ->and($fiche->photo_facade)->not->toBe($this->ancienneFacade);
        Storage::disk('public')->assertMissing($this->ancienneFacade);

        Http::assertSent(fn ($requete) => str_contains((string) $requete->body(), 'ExponentPushToken[usager-test]')
            && str_contains($requete->data()[0]['body'], 'La fiche de Pharmacie du Marché (test) est à jour'));
        $this->getJson('/api/v1/propositions', ['X-Device-Token' => $this->jeton])
            ->assertJsonPath('data.0.statut', 'en_ligne')->assertJsonPath('data.0.pharmacie_id', $fiche->id_public);
    });

    it('écarte la position : coordonnées et date de confirmation inchangées', function (): void {
        $id = ($this->recue)($this->toutProposer);
        ($this->valider)($id, ['ecarter' => ['position']])->assertOk()->assertJsonPath('data.champs_ecartes', ['position']);

        $fiche = $this->fiche->refresh();
        expect($fiche->lat())->toBe(5.36)
            ->and($fiche->position_confirmee_le?->toDateTimeString())->toBe('2026-12-01 08:00:00')
            ->and($fiche->adresse)->toBe('Face au marché, porte bleue');
    });

    it('une position écartée ne sert pas non plus à confirmer la fiche plus tard', function (): void {
        $this->fiche->update(['position_confirmee_le' => null]);
        $id = miseAJourRecue($this, metres: 10);
        Sanctum::actingAs(creerCompte(Role::Admin));
        ($this->valider)($id, ['ecarter' => ['position']])->assertOk();

        $this->artisan('pharmacies:reprendre-positions-confirmees')->assertSuccessful();
        expect($this->fiche->refresh()->position_confirmee_le)->toBeNull();
    });

    it('écarte la façade : la photo actuelle reste, celle de l\'usager n\'est pas publiée', function (): void {
        $id = ($this->recue)($this->toutProposer);
        ($this->valider)($id, ['ecarter' => ['facade']])->assertOk()->assertJsonPath('data.photos.0.publiee', false);

        expect($this->fiche->refresh()->photo_facade)->toBe($this->ancienneFacade)
            ->and(Storage::disk('public')->allFiles())->toBe([$this->ancienneFacade]);
    });

    it('écarte les horaires, même corrigés, et garde l\'adresse', function (): void {
        $id = ($this->recue)($this->toutProposer);
        ($this->valider)($id, ['ecarter' => ['horaires'], 'corrections' => ['horaires' => [], 'adresse' => 'Face au marché central']])->assertOk();

        $fiche = $this->fiche->refresh();
        expect($fiche->horaires->map->enPlage()->all())->toBe([['jour' => 1, 'ouverture' => '08:00', 'fermeture' => '18:00']])
            ->and($fiche->adresse)->toBe('Face au marché central')
            ->and($fiche->verifiee_le?->toDateString())->toBe('2026-12-26');
    });

    it('fiche notée 24h/24 : les horaires proposés retirent le 24h/24, sauf si l\'équipe les écarte', function (array $ecarter, bool $h24): void {
        $this->fiche->update(['h24' => true]);
        $id = ($this->recue)($this->toutProposer);
        $comparaison = collect($this->getJson("/api/v1/admin/releves/{$id}")->assertOk()->json('data.comparaison'))->keyBy('champ');
        expect($comparaison['h24'])->toMatchArray(['avant' => true, 'apres' => false, 'modifie' => true]);

        ($this->valider)($id, ['ecarter' => $ecarter])->assertOk();

        expect($this->fiche->refresh()->h24)->toBe($h24);
    })->with([
        'tout retenu' => [[], false],
        'horaires écartés' => [['horaires'], true],
        '24h/24 gardé par l\'équipe' => [['h24'], true],
    ]);

    it('fiche notée 24h/24 : une mise à jour sans horaires ne change pas l\'ouverture', function (): void {
        $this->fiche->update(['h24' => true]);
        ($this->valider)(($this->recue)(['adresse' => 'Face au marché']))->assertOk();

        expect($this->fiche->refresh()->h24)->toBeTrue();
    });

    it('ne date pas la vérification de la fiche pour une photo seule', function (array $champs, array $ecarter): void {
        $id = ($this->recue)($champs);
        ($this->valider)($id, ['ecarter' => $ecarter])->assertOk();

        expect($this->fiche->refresh()->verifiee_le?->toDateTimeString())->toBe('2026-12-01 08:00:00')
            ->and($this->fiche->photo_facade)->not->toBe($this->ancienneFacade);
    })->with([
        'façade seule envoyée' => [[], []],
        'adresse et horaires écartés' => [['adresse' => 'Fausse adresse', 'horaires' => PLAGES_PROPOSEES], ['adresse', 'horaires']],
    ]);

    it('refuse de tout écarter, un champ inconnu ou répété', function (array $ecarter, string $detail): void {
        $id = ($this->recue)($this->toutProposer);
        ($this->valider)($id, ['ecarter' => $ecarter, 'corrections' => ['nom' => 'Nom corrigé']])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => [$detail]]]);

        expect($this->fiche->refresh()->nom)->toBe('Pharmacie du Marché (test)')
            ->and(Releve::query()->sole()->statut)->toBe(StatutReleve::Envoye);
    })->with([
        'tout' => [['position', 'facade', 'adresse', 'horaires'], 'ecarter'],
        'inconnu' => [['gardes'], 'ecarter.0'],
        'répété' => [['position', 'position'], 'ecarter.0'],
    ]);

    it('refuse « ecarter » pour une création, l\'accepte si elle est fusionnée', function (): void {
        $id = mettreAJourFiche($this, ['pharmacie' => null, 'nom' => 'Nom approximatif', 'telephone' => '+2250000000123'])->assertCreated()->json('data.id');
        envoyerFacadeUsager($this, $id)->assertCreated();
        Sanctum::actingAs(creerCompte(Role::Admin));

        ($this->valider)($id, ['ecarter' => ['nom'], 'corrections' => ['adresse' => 'Quelque part']])
            ->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['ecarter']]]);
        ($this->valider)($id, ['ecarter' => ['nom', 'telephone'], 'fusionner_avec' => $this->fiche->id_public])
            ->assertOk()->assertJsonPath('data.type', 'mise_a_jour')->assertJsonPath('data.alertes', []);

        expect(Pharmacie::query()->count())->toBe(1)
            ->and($this->fiche->refresh()->nom)->toBe('Pharmacie du Marché (test)')
            ->and($this->fiche->telephone)->toBe('+2250000000111')
            // Fusion : comme avant, la fiche est vérifiée.
            ->and($this->fiche->verifiee_le?->toDateString())->toBe('2026-12-26');
    });

    it('rejette avec le nom de la fiche dans la notification', function (): void {
        $id = ($this->recue)();
        $this->postJson("/api/v1/admin/releves/{$id}/rejeter", ['raison' => 'Photo floue'])->assertOk();

        Http::assertSent(fn ($requete) => str_contains($requete->data()[0]['body'] ?? '', 'votre mise à jour de Pharmacie du Marché (test)'));
        $this->getJson('/api/v1/propositions', ['X-Device-Token' => $this->jeton])
            ->assertJsonPath('data.0.statut', 'refusee')->assertJsonPath('data.0.motif_refus', 'Photo floue');
    });
});

describe('relevés d\'agents', function (): void {
    it('ne change ni les règles de distance, ni le remplacement de photo, ni la vérification', function (): void {
        Sanctum::actingAs(creerAgent($this->abidjan));
        $id = $this->postJson('/api/v1/agent/releves', [
            'identifiant' => 'agent-000000001', 'pharmacie' => $this->fiche->id_public,
            'latitude' => 5.3650, 'longitude' => -3.9600, 'precision_m' => 8, 'releve_le' => '2026-12-26T09:55:00Z',
            'champs' => ['telephone' => '+2250000000222'],
        ])->assertCreated()->json('data.id');
        foreach ([1, 2] as $envoi) {
            $this->post("/api/v1/agent/releves/{$id}/photos", ['type' => 'facade', 'photo' => UploadedFile::fake()->image('f.jpg', 640, 480)], ['Accept' => 'application/json'])->assertCreated();
        }

        Sanctum::actingAs(creerCompte(Role::Admin));
        $this->getJson("/api/v1/admin/releves/{$id}")->assertOk()
            ->assertJsonPath('data.alertes', [])->assertJsonPath('data.ecart_fiche_m', null)
            ->assertJsonPath('data.position_simulee', null)->assertJsonPath('data.autres_en_attente', [])
            ->assertJsonPath('data.pharmacie_nom', 'Pharmacie du Marché (test)');
        $this->postJson("/api/v1/admin/releves/{$id}/valider")->assertOk();

        expect($this->fiche->refresh()->telephone)->toBe('+2250000000222')
            ->and($this->fiche->lat())->toBe(5.365)
            ->and($this->fiche->verifiee_le?->toDateString())->toBe('2026-12-26');
    });
});
