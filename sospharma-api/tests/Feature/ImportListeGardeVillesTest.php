<?php

declare(strict_types=1);

use App\Commun\Securite\Role;
use App\Modules\Gardes\Enums\StatutTour;
use App\Modules\Gardes\Models\Garde;
use App\Modules\Gardes\Models\TourGarde;
use App\Modules\Pharmacies\Models\Pharmacie;
use App\Modules\Territoire\Enums\StatutVille;
use App\Modules\Territoire\Models\Ville;
use App\Modules\Territoire\Models\Zone;
use Database\Seeders\VillesInterieurSeeder;
use Illuminate\Http\UploadedFile;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

/*
| Liste de garde de l'intérieur en tableur, sans ville choisie : la colonne commune porte la ville de chaque ligne.
| Abidjan (avec Songon) et les 30 villes de l'intérieur ; Bouaké a déjà la Pharmacie de la Cité.
*/

const LISTE_VILLES_CSV = "\u{FEFF}nom;adresse;quartier;commune;telephone;whatsapp;latitude;longitude;h24;services;assurances;id\n"
    ."Pharmacie de la Cite;IMMEUBLE FANNY;;Bouaké;27 31 60 08 37;;;;oui;;;\n"
    ."Pharmacie Principale;;;KORHOGO;27 36 86 08 35;;;;oui;;;\n"
    ."Pharmacie de Songon;SONGON-AGBAN / ROUTE DE DABOU;;Songon;07 59 26 40 33 / 01 01 35 11 16;;;;oui;;;\n"
    ."Pharmacie du Fleuve;;;Tombouctou;07 00 00 00 01;;;;oui;;;\n"
    ."Pharmacie Sans Ville;;;;07 00 00 00 02;;;;oui;;;\n"
    ."Pharmacie du Port;;;San Pedro;27 34 71 00 00;;;;oui;;;\n";

beforeEach(function (): void {
    $this->abidjan = creerAbidjan();
    creerZone($this->abidjan, 'Songon', [5.280, 5.380, -4.320, -4.100]);
    $this->seed(VillesInterieurSeeder::class);
    $this->bouake = Ville::query()->where('nom', 'Bouaké')->firstOrFail();
    $this->cite = creerPharmacie($this->bouake, ['nom' => 'Pharmacie de la Cité', 'telephone' => '+2252731600837']);
    Sanctum::actingAs(creerCompte(Role::Admin));
});

function importerListeVilles(array $donnees = [], string $contenu = LISTE_VILLES_CSV): TestResponse
{
    return test()->post('/api/v1/admin/listes-garde/import', $donnees + [
        'premier_jour' => '2026-12-12',
        'dernier_jour' => '2026-12-18',
        'fichier' => UploadedFile::fake()->createWithContent('liste-interieur.csv', $contenu),
    ], ['Accept' => 'application/json']);
}

it('crée les 33 villes de l\'intérieur « bientôt », sans toucher une ville déjà réglée', function (): void {
    $this->bouake->update(['statut' => StatutVille::Ouverte, 'latitude' => 7.7]);

    $this->seed(VillesInterieurSeeder::class);

    expect(Ville::query()->where('nom', '!=', 'Abidjan')->count())->toBe(33)
        ->and(Ville::query()->where('nom', 'Yamoussoukro')->value('statut'))->toBe(StatutVille::Bientot)
        ->and($this->bouake->fresh()->statut)->toBe(StatutVille::Ouverte)
        ->and((float) $this->bouake->fresh()->latitude)->toBe(7.7);
});

it('lit la liste réelle du 12 au 18 décembre en simulation : 79 pharmacies dans 31 brouillons, rien d\'écrit', function (): void {
    $avant = Pharmacie::query()->count();
    $contenu = (string) file_get_contents(base_path('tests/Fixtures/pharmacies-interieur-12-18-decembre-2026.csv'));

    $reponse = importerListeVilles(['simulation' => '1'], $contenu)->assertOk();
    verifierMeta($reponse->json());
    $bilan = $reponse->json('data');
    $tours = collect($bilan['tours'])->keyBy('ville');

    expect($bilan['lignes'])->toHaveCount(79)
        ->and($bilan['erreurs'])->toBe(0)
        ->and($bilan['ambigues'])->toBe(0)
        ->and($bilan['creees'] + $bilan['mises_a_jour'] + $bilan['inchangees'])->toBe(79)
        ->and($tours)->toHaveCount(31)
        ->and($tours['Bouaké']['gardes'])->toBe(8)
        ->and($tours['Abidjan']['gardes'])->toBe(2)
        ->and(collect($bilan['lignes'])->pluck('ville')->filter()->count())->toBe(79)
        ->and(TourGarde::query()->count())->toBe(0)
        ->and(Pharmacie::query()->count())->toBe($avant);
});

it('met chaque pharmacie de garde dans le brouillon de sa ville et signale les villes manquantes ou inconnues', function (): void {
    $reponse = importerListeVilles()->assertCreated()
        ->assertJsonStructure(['success', 'data' => [
            'simulation', 'creees', 'mises_a_jour', 'inchangees', 'ambigues', 'erreurs', 'retirees',
            'premier_jour', 'dernier_jour',
            'tours' => [['ville', 'tour', 'etat', 'gardes', 'debut', 'fin']],
            'lignes' => [['ligne', 'nom', 'action', 'pharmacie', 'methode', 'changements', 'messages', 'ville']],
        ]]);
    $bilan = $reponse->json('data');
    $lignes = collect($bilan['lignes'])->keyBy('ligne');

    expect($bilan['creees'])->toBe(3)
        ->and($bilan['erreurs'])->toBe(2)
        ->and(collect($bilan['tours'])->pluck('ville')->all())->toBe(['Abidjan', 'Bouaké', 'Korhogo', 'San-Pédro'])
        // Fiche sans commune : la liste la range dans la commune Bouaké, ce qui manquait.
        ->and($lignes[2]['action'])->toBe('mettre_a_jour')
        ->and($lignes[2]['changements'])->toBe(['zone'])
        ->and($lignes[2]['avant']['zone'])->toBeNull()
        ->and($lignes[2]['pharmacie']['id'])->toBe($this->cite->id_public)
        ->and($lignes[3]['ville'])->toBe('Korhogo')
        ->and($lignes[3]['valeurs']['commune'])->toBe('Korhogo')
        ->and($lignes[4]['ville'])->toBe('Abidjan')
        ->and($lignes[4]['valeurs']['commune'])->toBe('Songon')
        ->and($lignes[5]['action'])->toBe('erreur')
        ->and($lignes[5]['messages'][0])->toContain('Tombouctou')
        ->and($lignes[6]['messages'][0])->toContain('Ville manquante')
        ->and($lignes[7]['ville'])->toBe('San-Pédro');

    $korhogo = Pharmacie::query()->where('nom', 'Pharmacie Principale')->firstOrFail();
    $songon = Pharmacie::query()->where('nom', 'Pharmacie de Songon')->firstOrFail();
    expect($korhogo->ville->nom)->toBe('Korhogo')
        ->and($korhogo->zone->nom)->toBe('Korhogo')
        ->and($this->cite->fresh()->zone->nom)->toBe('Bouaké')
        ->and($songon->ville_id)->toBe($this->abidjan->id)
        ->and($songon->zone_id)->toBe(Zone::query()->where('nom', 'Songon')->value('id'))
        ->and(Pharmacie::query()->where('nom', 'Pharmacie du Fleuve')->exists())->toBeFalse();

    $tourBouake = TourGarde::query()->where('ville_id', $this->bouake->id)->firstOrFail();
    expect($tourBouake->statut)->toBe(StatutTour::Brouillon)
        ->and(Garde::query()->where('tour_garde_id', $tourBouake->id)->pluck('pharmacie_id')->all())->toBe([$this->cite->id])
        ->and(TourGarde::query()->count())->toBe(4);
});

it('laisse de côté les lignes retirées, sans brouillon pour une ville qui n\'a plus de pharmacie', function (): void {
    $bilan = importerListeVilles(['exclure' => [3, 5]])->assertCreated()->json('data');
    $lignes = collect($bilan['lignes'])->keyBy('ligne');

    expect($bilan['retirees'])->toBe(2)
        ->and($bilan['erreurs'])->toBe(1)
        ->and($lignes[3]['action'])->toBe('retiree')
        ->and($lignes[5]['action'])->toBe('retiree')
        ->and(collect($bilan['tours'])->pluck('ville')->all())->toBe(['Abidjan', 'Bouaké', 'San-Pédro'])
        ->and(Pharmacie::query()->where('nom', 'Pharmacie Principale')->exists())->toBeFalse();
});

it('range dans la commune de sa ville la pharmacie créée par la liste en texte collé', function (): void {
    $texte = "TOUR DE GARDE DU MOIS DE DECEMBRE 2026\n"
        ."SEMAINE DU SAMEDI 12 AU VENDREDI 18 DECEMBRE 2026\n"
        ."BOUAKE PHCIE DU MARCHE / M. KONE - TEL. 27 31 63 00 00 / FACE AU GRAND MARCHE\n";

    $this->postJson('/api/v1/admin/listes-garde/import', ['texte' => $texte])
        ->assertCreated()
        ->assertJsonPath('data.fiches_creees', 1);

    $marche = Pharmacie::query()->where('telephone', '+2252731630000')->sole();
    expect($marche->ville_id)->toBe($this->bouake->id)
        ->and($marche->zone->nom)->toBe('Bouaké')
        ->and($marche->aUnePosition())->toBeFalse();
});

it('exige la colonne commune quand aucune ville n\'est choisie', function (): void {
    importerListeVilles([], "nom;telephone\nPharmacie A;07 00 00 00 01\n")
        ->assertStatus(422)
        ->assertJsonPath('error.code', 'VALIDATION_FAILED');
});

it('regroupe les villes inconnues : une à créer, une mal écrite, corrigée sans toucher au fichier', function (): void {
    $csv = "nom;commune;telephone\nPharmacie A;Séguéla;07 00 00 00 11\nPharmacie B;SEGUELA;07 00 00 00 12\n"
        ."Pharmacie C;Yamoussokro;07 00 00 00 13\nPharmacie D;Tabou;07 00 00 00 14\n";

    $bilan = importerListeVilles(['simulation' => '1'], $csv)->assertOk()->json('data');
    // Tabou est une vraie ville, pas une faute pour Dabou.
    expect($bilan['villes_inconnues'])->toBe([
        ['nom' => 'Séguéla', 'lignes' => 2, 'suggestion' => null],
        ['nom' => 'Yamoussokro', 'lignes' => 1, 'suggestion' => 'Yamoussoukro'],
        ['nom' => 'Tabou', 'lignes' => 1, 'suggestion' => null],
    ]);

    test()->postJson('/api/v1/admin/villes', ['pays' => 'CI', 'nom' => 'Séguéla', 'statut' => 'bientot', 'latitude' => 7.9614, 'longitude' => -6.6702])->assertCreated();
    $bilan = importerListeVilles(['remplacer_villes' => [['de' => 'Yamoussokro', 'par' => 'Yamoussoukro']]], $csv)->assertCreated()->json('data');

    expect(array_column($bilan['villes_inconnues'], 'nom'))->toBe(['Tabou'])
        ->and(collect($bilan['tours'])->pluck('gardes', 'ville')->all())->toEqual(['Séguéla' => 2, 'Yamoussoukro' => 1])
        // Rangées dans la commune de leur ville, sans quoi l'app ne les montrerait pas.
        ->and(Pharmacie::query()->where('nom', 'like', 'Pharmacie _')->whereNull('zone_id')->count())->toBe(0);
});
