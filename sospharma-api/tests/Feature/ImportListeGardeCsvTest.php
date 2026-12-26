<?php

declare(strict_types=1);

use App\Commun\Securite\Role;
use App\Modules\Gardes\Enums\StatutTour;
use App\Modules\Gardes\Models\Garde;
use App\Modules\Gardes\Models\TourGarde;
use App\Modules\Pharmacies\Models\Pharmacie;
use App\Modules\Territoire\Models\Zone;
use Illuminate\Http\UploadedFile;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

/*
| Liste de garde reçue en tableur (même format que l'import des pharmacies), semaine du 31 octobre au 6 novembre.
| Abidjan (creerAbidjan : Cocody et Plateau) :
|  - Étoile : reconnue par son numéro, adresse déjà saisie ;
|  - Lagunes : reconnue par son nom à Cocody, adresse à vérifier ;
|  - deux « Pharmacie du Marché » à Cocody : la ligne est ambiguë.
*/

const LISTE_CSV = "\u{FEFF}nom;adresse;commune;telephone;whatsapp;h24\n"
    ."# Liste de l'Ordre, semaine du 31 octobre\n"
    ."Etoile;Autre adresse;Cocody;07 07 00 00 01 / 27 22 00 00 09;;oui\n"
    ."Pharmacie des Lagunes;RUE DES JARDINS;Cocody;27 22 44 55 66;;oui\n"
    ."Pharmacie du Marche;;Cocody;;;oui\n"
    ."Pharmacie du Commerce;AVENUE CHARDY;Plateau;27 20 21 22 23 | 07 08 09 10 11;07 08 09 10 11;oui\n";

beforeEach(function (): void {
    $this->ville = creerAbidjan();
    $cocody = Zone::query()->where('nom', 'Cocody')->firstOrFail();
    $this->etoile = creerPharmacie($this->ville, ['nom' => 'Pharmacie de l\'Étoile', 'zone_id' => $cocody->id, 'telephone' => '+2250707000001', 'adresse' => 'Rue A']);
    $this->lagunes = creerPharmacie($this->ville, ['nom' => 'Pharmacie des Lagunes', 'zone_id' => $cocody->id, 'adresse' => 'Adresse à vérifier']);
    $this->marche1 = creerPharmacie($this->ville, ['nom' => 'Pharmacie du Marché', 'zone_id' => $cocody->id]);
    $this->marche2 = creerPharmacie($this->ville, ['nom' => 'Pharmacie du Marché', 'zone_id' => $cocody->id]);
    Sanctum::actingAs(creerCompte(Role::Admin));
});

function importerListeCsv(array $donnees = [], string $contenu = LISTE_CSV): TestResponse
{
    return test()->post('/api/v1/admin/listes-garde/import', $donnees + [
        'ville' => 'vi_abj',
        'premier_jour' => '2026-10-31',
        'dernier_jour' => '2026-11-06',
        'fichier' => UploadedFile::fake()->createWithContent('liste-garde.csv', $contenu),
    ], ['Accept' => 'application/json']);
}

it('lit le fichier modèle réel en simulation : 117 pharmacies de garde, aucun numéro illisible, rien d\'écrit', function (): void {
    foreach (['Abobo', 'Adjamé', 'Anyama', 'Attécoubé', 'Bingerville', 'Koumassi', 'Marcory', 'Port-Bouët', 'Treichville', 'Yopougon'] as $i => $nom) {
        creerZone($this->ville, $nom, [6.0 + $i, 6.5 + $i, -5.0, -4.5]);
    }
    $avant = Pharmacie::query()->count();
    $contenu = (string) file_get_contents(base_path('tests/Fixtures/pharmacies-modele-31-octobre-06-novembre-2026.csv'));

    $reponse = importerListeCsv(['simulation' => '1'], $contenu)->assertOk();
    verifierMeta($reponse->json());
    $bilan = $reponse->json('data');
    $messages = collect($bilan['lignes'])->flatMap(fn (array $l): array => $l['messages']);

    expect($bilan['lignes'])->toHaveCount(117)
        ->and($bilan['erreurs'])->toBe(0)
        ->and($bilan['ambigues'])->toBe(0)
        ->and($bilan['creees'] + $bilan['mises_a_jour'] + $bilan['inchangees'])->toBe(117)
        ->and($messages->filter(fn (string $m): bool => str_starts_with($m, 'Téléphone illisible'))->all())->toBe([])
        // La colonne h24 (« oui » partout dans la liste de l'Ordre) n'est pas lue.
        ->and(collect($bilan['lignes'])->pluck('valeurs.h24')->unique()->all())->toBe([null])
        ->and($bilan['tour'])->toMatchArray(['ville' => 'Abidjan', 'tour' => null, 'etat' => 'cree', 'gardes' => 117])
        ->and(TourGarde::query()->count())->toBe(0)
        ->and(Pharmacie::query()->count())->toBe($avant);
});

it('crée le brouillon de la semaine avec les pharmacies reconnues et créées, sans appliquer la ligne ambiguë', function (): void {
    $reponse = importerListeCsv()->assertCreated()
        ->assertJsonStructure(['success', 'data' => [
            'simulation', 'creees', 'mises_a_jour', 'inchangees', 'ambigues', 'erreurs', 'retirees',
            'premier_jour', 'dernier_jour',
            'tour' => ['ville', 'tour', 'etat', 'gardes', 'debut', 'fin'],
            'lignes' => [['ligne', 'nom', 'action', 'pharmacie', 'methode', 'changements', 'messages', 'valeurs']],
        ], 'meta'])
        ->assertJsonPath('data.simulation', false)
        ->assertJsonPath('data.premier_jour', '2026-10-31')
        ->assertJsonPath('data.dernier_jour', '2026-11-06')
        ->assertJsonPath('data.tour.etat', 'cree')
        ->assertJsonPath('data.tour.gardes', 3)
        ->assertJsonPath('data.tour.debut', '2026-10-31T08:00:00Z')
        ->assertJsonPath('data.tour.fin', '2026-11-07T08:00:00Z')
        ->assertJsonPath('data.mises_a_jour', 2)
        ->assertJsonPath('data.creees', 1)
        ->assertJsonPath('data.ambigues', 1)
        // Ligne 3 : la remarque « # » garde son numéro de ligne, comme dans le tableur.
        ->assertJsonPath('data.lignes.0.ligne', 3)
        ->assertJsonPath('data.lignes.0.methode', 'telephone')
        ->assertJsonPath('data.lignes.0.changements', ['telephones'])
        ->assertJsonPath('data.lignes.1.changements', ['adresse', 'telephones'])
        ->assertJsonPath('data.lignes.2.action', 'ambigue');
    verifierMeta($reponse->json());

    $commerce = Pharmacie::query()->where('nom', 'Pharmacie du Commerce')->sole();
    $tour = TourGarde::query()->with('gardes')->sole();
    expect($tour->statut)->toBe(StatutTour::Brouillon)
        ->and($tour->id_public)->toBe($reponse->json('data.tour.tour'))
        ->and($tour->gardes->pluck('pharmacie_id')->sort()->values()->all())->toBe(collect([$this->etoile->id, $this->lagunes->id, $commerce->id])->sort()->values()->all())
        ->and($reponse->json('data.lignes.3.pharmacie.id'))->toBe($commerce->id_public);

    // Fiche reconnue complétée : numéro ajouté, principal et adresse saisie inchangés, 24h/24 jamais déduit.
    $etoile = $this->etoile->fresh();
    expect($etoile->telephone)->toBe('+2250707000001')
        ->and($etoile->telephones()->pluck('numero')->all())->toBe(['+2250707000001', '+2252722000009'])
        ->and($etoile->telephones()->where('numero', '+2252722000009')->value('origine')->value)->toBe('liste_garde')
        ->and($etoile->adresse)->toBe('Rue A')
        ->and($etoile->h24)->toBeFalse()
        ->and($this->lagunes->fresh()->adresse)->toBe('RUE DES JARDINS');

    // Fiche créée : tous les numéros, WhatsApp seulement celui de la colonne whatsapp, pas de 24h/24.
    expect($commerce->telephone)->toBe('+2252720212223')
        ->and($commerce->whatsapp)->toBe('+2250708091011')
        ->and($commerce->h24)->toBeFalse()
        ->and($commerce->zone->nom)->toBe('Plateau');

    // Ligne ambiguë : aucune des deux homonymes n'est touchée ni mise de garde.
    expect(Garde::query()->whereIn('pharmacie_id', [$this->marche1->id, $this->marche2->id])->exists())->toBeFalse();
});

it('remplace son brouillon quand on relance, et ne touche jamais un tour publié', function (): void {
    importerListeCsv()->assertCreated();
    $premier = TourGarde::query()->sole();

    // Relance sans la ligne de l'Étoile : même brouillon, gardes remplacées, rien n'est recréé.
    importerListeCsv(['exclure' => [3]])->assertCreated()
        ->assertJsonPath('data.tour.etat', 'remplace')
        ->assertJsonPath('data.tour.tour', $premier->id_public)
        ->assertJsonPath('data.tour.gardes', 2)
        ->assertJsonPath('data.creees', 0);
    expect(TourGarde::query()->count())->toBe(1)
        ->and(Garde::query()->count())->toBe(2)
        ->and(Pharmacie::query()->where('nom', 'Pharmacie du Commerce')->count())->toBe(1);

    TourGarde::query()->update(['statut' => StatutTour::Publie->value]);
    importerListeCsv(['simulation' => '1'])->assertOk()
        ->assertJsonPath('data.tour.etat', 'deja_publie')
        ->assertJsonPath('data.tour.gardes', 0);
    importerListeCsv()->assertCreated()->assertJsonPath('data.tour.etat', 'deja_publie');
    expect(Garde::query()->count())->toBe(2)
        ->and(TourGarde::query()->sole()->statut)->toBe(StatutTour::Publie);
});

it('n\'écrit rien en simulation et annonce le brouillon à remplacer', function (): void {
    importerListeCsv(['simulation' => '1'])->assertOk()
        ->assertJsonPath('data.simulation', true)
        ->assertJsonPath('data.tour.etat', 'cree')
        ->assertJsonPath('data.tour.tour', null)
        ->assertJsonPath('data.tour.gardes', 3)
        ->assertJsonPath('data.lignes.3.pharmacie', null);
    expect(TourGarde::query()->count())->toBe(0)
        ->and(Pharmacie::query()->count())->toBe(4)
        ->and($this->etoile->telephones()->count())->toBe(1);

    importerListeCsv()->assertCreated();
    $tour = TourGarde::query()->sole();
    importerListeCsv(['simulation' => '1'])->assertOk()
        ->assertJsonPath('data.tour.etat', 'remplace')
        ->assertJsonPath('data.tour.tour', $tour->id_public);
});

it('signale une fiche désactivée, qui bloque le tour jusqu\'à sa réactivation', function (): void {
    $this->lagunes->update(['actif' => false]);

    $bilan = importerListeCsv()->assertCreated()->json('data');
    $ligne = collect($bilan['lignes'])->firstWhere('pharmacie.id', $this->lagunes->id_public);
    $tour = "/api/v1/admin/tours-garde/{$bilan['tour']['tour']}";
    $blocages = fn (): array => collect($this->postJson("{$tour}/controler")->assertOk()->json('data.problemes'))
        ->where('type', 'pharmacie_inconnue')->values()->all();

    // L'import ne réactive rien de lui-même.
    expect($ligne['desactivee'])->toBeTrue()
        ->and($this->lagunes->fresh()->actif)->toBeFalse()
        ->and($blocages())->toHaveCount(1);

    $this->patchJson("/api/v1/admin/pharmacies/{$this->lagunes->id_public}", ['actif' => true])->assertOk();

    expect($this->lagunes->fresh()->actif)->toBeTrue()
        ->and($blocages())->toBe([]);
});

it('laisse de côté les lignes retirées dans l\'aperçu', function (): void {
    importerListeCsv(['exclure' => [6]])->assertCreated()
        ->assertJsonPath('data.retirees', 1)
        ->assertJsonPath('data.lignes.3.action', 'retiree')
        ->assertJsonPath('data.tour.gardes', 2);

    expect(Pharmacie::query()->where('nom', 'Pharmacie du Commerce')->exists())->toBeFalse();
});

it('signale une pharmacie en double dans le fichier et ne la crée qu\'une fois', function (): void {
    $contenu = "nom;commune;telephone\nPharmacie Nouvelle Aube;Plateau;05 05 05 05 05\nPhcie Aube Nouvelle;Plateau;05 05 05 05 05\nEtoile;;07 07 00 00 01\nPharmacie de l'Etoile;;07 07 00 00 01\n";

    importerListeCsv([], $contenu)->assertCreated()
        ->assertJsonPath('data.creees', 1)
        ->assertJsonPath('data.erreurs', 2)
        ->assertJsonPath('data.lignes.1.messages', ['Même pharmacie que la ligne 2 : ligne écartée.'])
        ->assertJsonPath('data.lignes.3.messages', ['Même fiche que la ligne 4 : ligne écartée.'])
        ->assertJsonPath('data.tour.gardes', 2);
});

it('met en erreur une ligne illisible sans bloquer les autres', function (): void {
    importerListeCsv([], "nom;telephone\nPharmacie Illisible;07 07 ab\nPharmacie Lisible;05 05 05 05 06\n")->assertCreated()
        ->assertJsonPath('data.erreurs', 1)
        ->assertJsonPath('data.lignes.0.action', 'erreur')
        ->assertJsonPath('data.tour.gardes', 1);
});

it('refuse un visiteur non connecté', function (): void {
    $this->app['auth']->forgetGuards();

    importerListeCsv()->assertStatus(401)->assertJsonPath('error.code', 'UNAUTHENTICATED');
    expect(TourGarde::query()->count())->toBe(0);
});

it('réserve l\'import aux admins, même pour l\'éditeur de la ville', function (): void {
    Sanctum::actingAs(creerCompte(Role::EditeurVille, $this->ville));

    importerListeCsv()->assertForbidden()->assertJsonPath('error.code', 'FORBIDDEN');
    expect(TourGarde::query()->count())->toBe(0)
        ->and(Pharmacie::query()->count())->toBe(4);
});

it('valide la ville, la période et une seule source à la fois', function (): void {
    importerListeCsv(['premier_jour' => null, 'dernier_jour' => '2026-10-01', 'ville' => 'vi_inconnue'])
        ->assertStatus(422)
        ->assertJsonPath('error.code', 'VALIDATION_FAILED')
        ->assertJsonValidationErrors(['ville', 'premier_jour'], 'error.details');

    importerListeCsv(['premier_jour' => '2026-11-06', 'dernier_jour' => '2026-10-31'])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['dernier_jour'], 'error.details');

    importerListeCsv(['texte' => 'COCODY PHCIE DES LAGUNES - TEL. 27 22 44 55 66', 'exclure' => ['x']])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['texte', 'exclure.0'], 'error.details');

    expect(TourGarde::query()->count())->toBe(0);
});
