<?php

declare(strict_types=1);

use App\Commun\Securite\Role;
use App\Modules\Notifications\Models\Appareil;
use App\Modules\Territoire\Models\Ville;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;

/*
| Statistiques d'utilisateurs anonymes (décision 66) : un jour d'utilisation par appareil,
| et rien d'autre ; endpoint réservé à l'admin.
*/

beforeEach(function (): void {
    $this->travelTo(now()->parse('2026-12-12T10:00:00Z'));
    $this->abidjan = creerAbidjan();
    $this->yamoussoukro = creerVille($this->abidjan->pays, 'Yamoussoukro', idPublic: 'vi_yam');
});

/** Écritures SQL (insert, update) sur les appareils et leur activité pendant $action. */
function ecrituresActivite(Closure $action): int
{
    $ecritures = 0;
    DB::listen(function ($requete) use (&$ecritures): void {
        if (preg_match('/^\s*(insert|update)\b.*\b(appareils|activite_appareils)\b/i', $requete->sql) === 1) {
            $ecritures++;
        }
    });
    $action();

    return $ecritures;
}

function installerAppareil(?string $plateforme, ?Ville $ville, string $installeLe, array $joursActifs = []): Appareil
{
    $appareil = new Appareil;
    $appareil->forceFill([
        'identifiant_anonyme' => 'stat-'.Str::random(12),
        'jeton_hash' => Appareil::hacherJeton(Str::random(20)),
        'plateforme' => $plateforme,
        'ville_id' => $ville?->id,
        'notification_garde' => true,
        'actif' => true,
        'created_at' => $installeLe,
        'updated_at' => $installeLe,
    ])->save();
    foreach ($joursActifs as $jour) {
        DB::table('activite_appareils')->insert(['appareil_id' => $appareil->id, 'jour' => $jour]);
    }

    return $appareil;
}

describe('enregistrement de l\'activité', function (): void {
    it('compte le jour de l\'installation, puis un jour par jour d\'utilisation, sans réécrire le même jour', function (): void {
        $enregistrement = $this->postJson('/api/v1/appareils', ['identifiant_anonyme' => 'appareil-stat-0001-abcdef', 'plateforme' => 'android'])
            ->assertCreated();
        $jeton = $enregistrement->json('data.jeton');
        $appareil = Appareil::query()->where('identifiant_anonyme', 'appareil-stat-0001-abcdef')->sole();
        expect(DB::table('activite_appareils')->where('appareil_id', $appareil->id)->pluck('jour')->all())->toBe(['2026-12-12'])
            ->and($appareil->derniere_activite_le?->toDateString())->toBe('2026-12-12');

        // Même jour : la route publique (appareil.optionnel) et la route de l'appareil n'écrivent rien de plus.
        $ecritures = ecrituresActivite(function () use ($jeton): void {
            $this->getJson('/api/v1/pharmacies/proches?lat=5.355&lng=-3.97', ['X-Device-Token' => $jeton])->assertOk();
            $this->getJson('/api/v1/appareils/moi/favoris', ['X-Device-Token' => $jeton])->assertOk();
        });
        expect($ecritures)->toBe(0);

        // Le lendemain : deux écritures (la date d'activité, la ligne du jour), puis plus rien.
        $this->travelTo(now()->parse('2026-12-13T07:30:00Z'));
        expect(ecrituresActivite(fn () => $this->getJson('/api/v1/pharmacies/proches?lat=5.355&lng=-3.97', ['X-Device-Token' => $jeton])->assertOk()))->toBe(2)
            ->and(ecrituresActivite(fn () => $this->getJson('/api/v1/pharmacies/proches?lat=5.355&lng=-3.97', ['X-Device-Token' => $jeton])->assertOk()))->toBe(0)
            ->and(DB::table('activite_appareils')->where('appareil_id', $appareil->id)->orderBy('jour')->pluck('jour')->all())->toBe(['2026-12-12', '2026-12-13'])
            ->and($appareil->refresh()->derniere_activite_le?->toDateTimeString())->toBe('2026-12-13 07:30:00');
    });

    it('n\'écrit rien pour un jeton inconnu ou absent', function (): void {
        expect(ecrituresActivite(function (): void {
            $this->getJson('/api/v1/pharmacies/proches?lat=5.355&lng=-3.97', ['X-Device-Token' => 'dev_inconnu'])->assertOk();
            $this->getJson('/api/v1/pharmacies/proches?lat=5.355&lng=-3.97')->assertOk();
        }))->toBe(0)
            ->and(DB::table('activite_appareils')->count())->toBe(0);
    });

    it('ne fait jamais échouer la requête si l\'écriture échoue', function (): void {
        $jeton = $this->postJson('/api/v1/appareils', ['identifiant_anonyme' => 'appareil-stat-0002-abcdef'])->assertCreated()->json('data.jeton');
        Schema::drop('activite_appareils');
        Log::spy();

        $this->travelTo(now()->parse('2026-12-13T08:00:00Z'));
        $this->getJson('/api/v1/appareils/moi/favoris', ['X-Device-Token' => $jeton])->assertOk();

        Log::shouldHaveReceived('warning')->withArgs(fn (string $message): bool => $message === 'Activité de l\'appareil non enregistrée')->once();
        // La date n'avance pas : la requête suivante retentera la ligne du jour.
        expect(Appareil::query()->where('identifiant_anonyme', 'appareil-stat-0002-abcdef')->value('derniere_activite_le')?->toDateString())->toBe('2026-12-12');
    });

    it('purge les jours de plus de 400 jours, tous les jours', function (): void {
        installerAppareil('android', $this->abidjan, '2025-01-01 08:00:00', ['2025-11-06', '2025-11-07', '2026-12-12']);

        $this->artisan('notifications:purger-activite')->assertSuccessful();

        expect(DB::table('activite_appareils')->orderBy('jour')->pluck('jour')->all())->toBe(['2025-11-07', '2026-12-12']);
        $this->artisan('schedule:list')->expectsOutputToContain('notifications:purger-activite')->assertSuccessful();
    });
});

describe('GET /admin/statistiques/utilisateurs', function (): void {
    beforeEach(function (): void {
        installerAppareil('android', $this->abidjan, '2026-11-01 09:00:00', ['2026-11-20', '2026-12-10', '2026-12-12']);
        installerAppareil('ios', $this->abidjan, '2026-12-05 18:00:00', ['2026-12-05', '2026-12-12']);
        installerAppareil(null, $this->yamoussoukro, '2026-12-11 23:59:59', ['2026-12-11']);
        installerAppareil('android', $this->abidjan, '2025-01-01 08:00:00', ['2025-06-01']);
        $this->url = '/api/v1/admin/statistiques/utilisateurs';
    });

    it('donne les totaux et une entrée par jour des 30 derniers jours, zéros compris', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));

        $json = $this->getJson($this->url)->assertOk()->json();
        verifierMeta($json);
        $donnees = $json['data'];

        expect($donnees['periode'])->toBe(['du' => '2026-11-13', 'au' => '2026-12-12', 'regroupement' => 'jour'])
            ->and($donnees['totaux'])->toBe([
                'installations' => 4,
                'actifs_jour' => 2,
                'actifs_7_jours' => 3,
                'actifs_30_jours' => 3,
                'par_plateforme' => ['android' => 2, 'ios' => 1, 'inconnue' => 1],
            ])
            ->and($donnees['series'])->toHaveCount(30)
            ->and($donnees['series'][0])->toBe(['debut' => '2026-11-13', 'installations' => 0, 'actifs' => 0, 'actifs_android' => 0, 'actifs_ios' => 0]);

        $parJour = collect($donnees['series'])->keyBy('debut');
        expect($parJour['2026-12-12'])->toBe(['debut' => '2026-12-12', 'installations' => 0, 'actifs' => 2, 'actifs_android' => 1, 'actifs_ios' => 1])
            ->and($parJour['2026-12-11'])->toBe(['debut' => '2026-12-11', 'installations' => 1, 'actifs' => 1, 'actifs_android' => 0, 'actifs_ios' => 0])
            ->and($parJour['2026-12-05'])->toBe(['debut' => '2026-12-05', 'installations' => 1, 'actifs' => 1, 'actifs_android' => 0, 'actifs_ios' => 1])
            ->and($parJour['2026-11-20']['actifs_android'])->toBe(1)
            ->and(array_keys($parJour->all()))->toBe(collect($donnees['series'])->pluck('debut')->sort()->values()->all());
    });

    it('filtre par ville', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));

        $totaux = $this->getJson($this->url.'?ville=vi_abj')->assertOk()->json('data.totaux');

        expect($totaux)->toBe([
            'installations' => 3,
            'actifs_jour' => 2,
            'actifs_7_jours' => 2,
            'actifs_30_jours' => 2,
            'par_plateforme' => ['android' => 2, 'ios' => 1, 'inconnue' => 0],
        ]);
    });

    it('regroupe par semaine du lundi au dimanche, la première coupée à « du »', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));

        $series = $this->getJson($this->url.'?regroupement=semaine')->assertOk()->json('data.series');

        expect(array_column($series, 'debut'))->toBe(['2026-11-13', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07'])
            ->and($series[1])->toMatchArray(['actifs' => 1, 'actifs_android' => 1])
            ->and($series[2])->toMatchArray(['installations' => 0, 'actifs' => 0])
            ->and($series[3])->toBe(['debut' => '2026-11-30', 'installations' => 1, 'actifs' => 1, 'actifs_android' => 0, 'actifs_ios' => 1])
            // L'appareil Android actif deux jours de la semaine ne compte qu'une fois.
            ->and($series[4])->toBe(['debut' => '2026-12-07', 'installations' => 1, 'actifs' => 3, 'actifs_android' => 1, 'actifs_ios' => 1]);
    });

    it('regroupe par mois civil', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));

        $donnees = $this->getJson($this->url.'?regroupement=mois&du=2026-11-01&au=2026-12-12')->assertOk()->json('data');

        expect($donnees['periode'])->toBe(['du' => '2026-11-01', 'au' => '2026-12-12', 'regroupement' => 'mois'])
            ->and($donnees['series'])->toBe([
                ['debut' => '2026-11-01', 'installations' => 1, 'actifs' => 1, 'actifs_android' => 1, 'actifs_ios' => 0],
                ['debut' => '2026-12-01', 'installations' => 2, 'actifs' => 3, 'actifs_android' => 1, 'actifs_ios' => 1],
            ]);
    });

    it('prend « au » comme fin des 30 jours et des totaux', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));

        $donnees = $this->getJson($this->url.'?au=2026-12-05')->assertOk()->json('data');

        expect($donnees['periode']['du'])->toBe('2026-11-06')
            ->and($donnees['totaux']['installations'])->toBe(3)
            ->and($donnees['totaux']['actifs_jour'])->toBe(1);
    });

    it('accepte 400 jours, pas un de plus, et valide chaque paramètre', function (): void {
        Sanctum::actingAs(creerCompte(Role::Admin));

        $this->getJson($this->url.'?du=2025-11-07&au=2026-12-12&regroupement=mois')->assertOk()->assertJsonCount(14, 'data.series');
        $this->getJson($this->url.'?du=2025-11-06&au=2026-12-12')->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_FAILED')
            ->assertJsonPath('error.details.du.0', 'Choisissez une période de 400 jours au plus.');
        $this->getJson($this->url.'?du=2026-12-12&au=2026-12-01')->assertStatus(422)->assertJsonValidationErrors(['du'], 'error.details');
        $this->getJson($this->url.'?du=12/11/2026')->assertStatus(422)->assertJsonValidationErrors(['du'], 'error.details');
        $this->getJson($this->url.'?regroupement=annee')->assertStatus(422)->assertJsonValidationErrors(['regroupement'], 'error.details');
        $this->getJson($this->url.'?ville=vi_inconnue')->assertStatus(422)->assertJsonValidationErrors(['ville'], 'error.details');
    });

    it('est réservé à l\'admin', function (): void {
        $this->getJson($this->url)->assertUnauthorized()->assertJsonPath('error.code', 'UNAUTHENTICATED');

        foreach ([creerCompte(Role::EditeurVille, $this->abidjan), creerAgent($this->abidjan)] as $compte) {
            Sanctum::actingAs($compte);
            $this->getJson($this->url)->assertForbidden()->assertJsonPath('error.code', 'FORBIDDEN');
        }
    });
});
