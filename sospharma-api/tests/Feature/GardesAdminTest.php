<?php

declare(strict_types=1);

use App\Commun\Securite\Role;
use App\Modules\Gardes\Enums\StatutTour;
use App\Modules\Gardes\Models\TourGarde;
use App\Modules\Pharmacies\Enums\OrigineTelephone;
use App\Modules\Pharmacies\Models\Pharmacie;
use App\Modules\Pharmacies\Services\TelephonesPharmacie;
use App\Modules\Territoire\Models\Ville;
use App\Modules\Territoire\Models\Zone;
use Laravel\Sanctum\Sanctum;

/*
| Écran « De garde » du back-office : les pharmacies de garde à un instant, toutes villes, en cartes
| paginées avec filtres (19 déc. 2026, après la liste du 12 au 18 publiée sur la mauvaise semaine).
| Le 19 déc. 2026 à 10:00 UTC.
*/

/** Tour publié (ou brouillon) de $ville qui couvre [$debut, $fin[ avec ces pharmacies. */
function tourAvec(Ville $ville, string $debut, string $fin, array $pharmacies, StatutTour $statut = StatutTour::Publie): TourGarde
{
    $tour = TourGarde::query()->create(['ville_id' => $ville->id, 'debut' => $debut, 'fin' => $fin, 'statut' => $statut]);
    foreach ($pharmacies as $pharmacie) {
        $tour->gardes()->create(['pharmacie_id' => $pharmacie->id, 'debut' => $debut, 'fin' => $fin]);
    }

    return $tour;
}

beforeEach(function (): void {
    $this->travelTo(now()->parse('2026-12-19T10:00:00Z'));

    $this->abidjan = creerAbidjan();
    $cocody = Zone::query()->where('nom', 'Cocody')->sole();
    $this->bouake = creerVille($this->abidjan->pays, 'Bouaké', idPublic: 'vi_bke');

    $this->latrille = creerPharmacie($this->abidjan, [
        'nom' => 'Pharmacie Latrille', 'zone_id' => $cocody->id, 'adresse' => 'Face au marché, boulevard Latrille',
        'telephone' => '+2252722445566', 'position_confirmee_le' => now()->subMonth(),
    ]);
    app(TelephonesPharmacie::class)->ajouter($this->latrille, ['+2250707070707'], OrigineTelephone::Admin);
    $this->etoile = creerPharmacie($this->abidjan, ['nom' => 'Pharmacie Belle-Vue', 'telephone' => '05 05 05 05 05', 'latitude' => null, 'longitude' => null]);
    $this->airFrance = creerPharmacie($this->bouake, ['nom' => 'Pharmacie Air France', 'quartier' => 'Air France', 'telephone' => '27 33 77 81 57']);
    $fermee = creerPharmacie($this->bouake, ['nom' => 'Pharmacie fermée', 'actif' => false]);
    $passee = creerPharmacie($this->bouake, ['nom' => 'Pharmacie de la semaine passée']);
    $brouillon = creerPharmacie($this->abidjan, ['nom' => 'Pharmacie du brouillon']);

    $tourAbidjan = tourAvec($this->abidjan, '2026-12-19 08:00:00', '2026-12-26 08:00:00', [$this->latrille, $this->etoile]);
    $tourAbidjan->gardes()->where('pharmacie_id', $this->latrille->id)->update(['confirmee_le' => now()->subHour()]);
    tourAvec($this->bouake, '2026-12-19 08:00:00', '2026-12-26 08:00:00', [$this->airFrance, $fermee]);
    tourAvec($this->bouake, '2026-12-12 08:00:00', '2026-12-19 08:00:00', [$passee]);
    tourAvec($this->abidjan, '2026-12-19 08:00:00', '2026-12-26 08:00:00', [$brouillon], StatutTour::Brouillon);

    Sanctum::actingAs(creerCompte(Role::Admin));
});

it('liste les gardes publiées en cours, par ville puis commune puis nom, avec ce qu’il faut pour appeler', function (): void {
    $reponse = $this->getJson('/api/v1/admin/gardes')->assertOk();

    // Latrille (Cocody) avant Belle-Vue, sans commune : les fiches sans commune finissent leur ville.
    expect(array_column(array_column($reponse->json('data'), 'pharmacie'), 'nom'))
        ->toBe(['Pharmacie Latrille', 'Pharmacie Belle-Vue', 'Pharmacie Air France'])
        ->and($reponse->json('meta.pagination.total'))->toBe(3)
        ->and($reponse->json('meta.instant'))->toBe('2026-12-19T10:00:00Z');

    $latrille = collect($reponse->json('data'))->firstWhere('pharmacie.nom', 'Pharmacie Latrille');
    expect($latrille['ville'])->toBe(['id' => 'vi_abj', 'nom' => 'Abidjan'])
        ->and($latrille['tour']['debut'])->toBe('2026-12-19T08:00:00Z')
        ->and($latrille['confirmee_le'])->toBe('2026-12-19T09:00:00Z')
        ->and($latrille['pharmacie'])->toMatchArray([
            'adresse' => 'Face au marché, boulevard Latrille',
            'commune' => 'Cocody',
            'position' => 'relevee',
        ])
        ->and($latrille['pharmacie']['telephones'])->toBe([
            ['numero' => '+2252722445566', 'principal' => true, 'whatsapp' => false],
            ['numero' => '+2250707070707', 'principal' => false, 'whatsapp' => false],
        ]);
});

it('donne une autre semaine par son instant', function (): void {
    $noms = fn (string $instant): array => array_column(array_column(
        $this->getJson('/api/v1/admin/gardes?instant='.$instant)->assertOk()->json('data'), 'pharmacie'), 'nom');

    expect($noms('2026-12-15T12:00:00Z'))->toBe(['Pharmacie de la semaine passée'])
        ->and($noms('2027-01-02T12:00:00Z'))->toBe([]);
});

it('compte chaque filtre d’état et filtre par état', function (): void {
    $reponse = $this->getJson('/api/v1/admin/gardes')->assertOk();
    expect($reponse->json('meta.compteurs'))->toBe([
        'toutes' => 3, 'villes' => 2, 'par_ville' => ['vi_abj' => 2, 'vi_bke' => 1], 'non_confirmees' => 2, 'position_a_confirmer' => 2, 'un_numero' => 2,
        'par_commune' => ['vi_abj' => ['Cocody' => 1]],
    ]);

    $noms = fn (string $etat): array => array_column(array_column(
        $this->getJson('/api/v1/admin/gardes?filter[etat]='.$etat)->assertOk()->json('data'), 'pharmacie'), 'nom');
    expect($noms('non_confirmees'))->toBe(['Pharmacie Belle-Vue', 'Pharmacie Air France'])
        ->and($noms('position_a_confirmer'))->toBe(['Pharmacie Belle-Vue', 'Pharmacie Air France'])
        ->and($noms('un_numero'))->toBe(['Pharmacie Belle-Vue', 'Pharmacie Air France']);

    $this->getJson('/api/v1/admin/gardes?filter[etat]=inconnu')->assertStatus(400);
});

it('compte aussi chaque ville après le filtre d’état, pour l’en-tête « 2 sur 3 »', function (): void {
    $compteurs = $this->getJson('/api/v1/admin/gardes?filter[etat]=un_numero')->assertOk()->json('meta.compteurs');

    expect($compteurs['par_ville'])->toBe(['vi_abj' => 2, 'vi_bke' => 1])
        ->and($compteurs['toutes'])->toBe(3);
    $filtre = $compteurs['par_ville_filtre'];
    expect(array_sum($filtre))->toBe(2);
    expect($this->getJson('/api/v1/admin/gardes')->json('meta.compteurs'))->not->toHaveKey('par_ville_filtre');
});

it('distingue une position absente d’une position approximative', function (): void {
    $parNom = collect($this->getJson('/api/v1/admin/gardes')->json('data'))->keyBy('pharmacie.nom');

    expect($parNom['Pharmacie Belle-Vue']['pharmacie']['position'])->toBe('a_confirmer')
        ->and($parNom['Pharmacie Air France']['pharmacie']['position'])->toBe('approximative');
});

it('filtre par ville et cherche par nom, quartier ou chiffres d’un numéro', function (): void {
    $noms = fn (string $requete): array => array_column(array_column(
        $this->getJson('/api/v1/admin/gardes?'.$requete)->assertOk()->json('data'), 'pharmacie'), 'nom');

    expect($noms('filter[ville]=vi_bke'))->toBe(['Pharmacie Air France'])
        ->and($noms('q=Latrille'))->toBe(['Pharmacie Latrille'])
        ->and($noms('q=Air%20France'))->toBe(['Pharmacie Air France'])
        ->and($noms('q=07%2007%2007'))->toBe(['Pharmacie Latrille'])
        ->and($noms('q=0505'))->toBe(['Pharmacie Belle-Vue']);

    // Les compteurs suivent la ville et la recherche.
    expect($this->getJson('/api/v1/admin/gardes?filter[ville]=vi_bke')->json('meta.compteurs.toutes'))->toBe(1);
});

it('pagine', function (): void {
    $reponse = $this->getJson('/api/v1/admin/gardes?per_page=2&page=2')->assertOk();

    expect(array_column(array_column($reponse->json('data'), 'pharmacie'), 'nom'))->toBe(['Pharmacie Air France'])
        ->and($reponse->json('meta.pagination'))->toBe(['page' => 2, 'per_page' => 2, 'total' => 3, 'last_page' => 2])
        // La page d'avant finissait par Belle-Vue, à Abidjan sans commune : Bouaké commence ici.
        ->and($reponse->json('meta.precedent'))->toBe(['ville' => 'vi_abj', 'commune' => null])
        ->and($this->getJson('/api/v1/admin/gardes?per_page=1&page=2')->json('meta.precedent'))->toBe(['ville' => 'vi_abj', 'commune' => 'Cocody'])
        ->and($this->getJson('/api/v1/admin/gardes')->json('meta.precedent'))->toBeNull();
});

it('compte par commune ce qui est listé, filtre d’état compris', function (): void {
    $plateau = Zone::query()->where('nom', 'Plateau')->sole();
    $this->etoile->update(['zone_id' => $plateau->id]);

    expect($this->getJson('/api/v1/admin/gardes')->json('meta.compteurs.par_commune'))
        ->toBe(['vi_abj' => ['Cocody' => 1, 'Plateau' => 1]])
        ->and($this->getJson('/api/v1/admin/gardes?filter[etat]=non_confirmees')->json('meta.compteurs.par_commune'))
        ->toBe(['vi_abj' => ['Plateau' => 1]]);
});

it('limite un éditeur de ville à la sienne, même s’il demande une autre ville', function (): void {
    Sanctum::actingAs(creerCompte(Role::EditeurVille, $this->bouake));

    $reponse = $this->getJson('/api/v1/admin/gardes?filter[ville]=vi_abj')->assertOk();

    expect(array_column(array_column($reponse->json('data'), 'pharmacie'), 'nom'))->toBe(['Pharmacie Air France']);
});

it('refuse un agent terrain et un instant illisible', function (): void {
    $this->getJson('/api/v1/admin/gardes?instant=demain')->assertStatus(422);

    Sanctum::actingAs(creerAgent($this->abidjan));
    $this->getJson('/api/v1/admin/gardes')->assertForbidden();

    expect(Pharmacie::query()->count())->toBe(6);
});
