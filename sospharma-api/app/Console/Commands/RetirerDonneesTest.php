<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Commun\Fichiers\PhotosFacadesPubliques;
use App\Modules\Comptes\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Retire de la base les données des seeders de test (décision 67), reconnues à leurs marques exactes :
 * pharmacies ph_test01…ph_test20 (PharmaciesTestSeeder), assurances as_test_… (AssurancesTestSeeder),
 * comptes @sospharma.test et « Admin de test » (ComptesTestSeeder), tour tg_test_semaine (TourGardeTestSeeder).
 *
 * Elle touche presque tous les modules : elle vit ici, hors des modules, comme sauvegarde:base,
 * et passe par des requêtes de base sur les tables plutôt que par les services de chaque module.
 * Une donnée réelle liée à une donnée de test garde tout, sauf le lien. Les appareils ne sont jamais touchés.
 */
class RetirerDonneesTest extends Command
{
    protected $signature = 'donnees:retirer-test
        {--simulation : Affiche ce qui serait retiré, sans rien écrire (à lancer d\'abord)}
        {--force : Ne demande pas de confirmation}';

    protected $description = 'Retire les pharmacies, assurances, comptes et tours de garde des seeders de test (commencer par --simulation).';

    /** Les régimes publics réels ne sont jamais retirés, quelle que soit leur marque. */
    private const ASSURANCES_PROTEGEES = ['cmu', 'mugef-ci'];

    private const ASSURANCES_TEST = ['as_test_muta', 'as_test_mutb', 'as_test_priva', 'as_test_privb', 'as_test_privc'];

    private const TOUR_TEST = 'tg_test_semaine';

    private const NOM_ADMIN_TEST = 'Admin de test';

    public function handle(PhotosFacadesPubliques $photos): int
    {
        $simulation = (bool) $this->option('simulation');
        $inventaire = $this->inventaire();
        $this->afficher($inventaire, $simulation);

        if ($inventaire['a_retirer'] === 0) {
            $this->info('Aucune donnée de test dans la base.');

            return self::SUCCESS;
        }
        if ($simulation) {
            $this->line('Simulation : rien n\'a été écrit. Faites une sauvegarde (php artisan sauvegarde:base), puis relancez sans --simulation.');

            return self::SUCCESS;
        }
        if (! $this->option('force') && ! $this->confirm('Retirer définitivement ces données de test ?')) {
            $this->warn('Rien n\'a été retiré.');

            return self::FAILURE;
        }

        try {
            DB::transaction(fn () => $this->retirer($inventaire));
        } catch (Throwable $e) {
            Log::error('Retrait des données de test annulé', ['erreur' => $e->getMessage()]);
            $this->error('Retrait annulé, rien n\'a été modifié : '.$e->getMessage());

            return self::FAILURE;
        }

        // Après la transaction seulement : une photo n'est supprimée que si sa fiche l'est.
        foreach ($inventaire['photos'] as $photo) {
            $photos->supprimer($photo);
        }

        Log::warning('Données de test retirées', [
            'tables' => array_map(fn (array $l): int => $l['nombre'], $inventaire['tables']),
            'liens_reels' => array_map(fn (array $l): int => $l['nombre'], $inventaire['liens']),
            'comptes_desactives' => $inventaire['comptes_desactives']->count(),
        ]);
        $this->info('Données de test retirées.');

        return self::SUCCESS;
    }

    /**
     * Tout ce qui serait retiré ou détaché, calculé sans rien écrire.
     *
     * @return array{
     *     pharmacies: Collection<int, object>, assurances: Collection<int, object>, tours: Collection<int, object>,
     *     comptes: Collection<int, object>, comptes_desactives: Collection<int, object>, photos: list<string>,
     *     tables: array<string, array{nombre: int, exemples: string}>, liens: array<string, array{nombre: int, exemples: string}>,
     *     a_retirer: int
     * }
     */
    private function inventaire(): array
    {
        // « ph_test » suivi de deux chiffres : un identifiant tiré au hasard a 10 caractères après « ph_ ».
        $pharmacies = DB::table('pharmacies')->where('id_public', 'like', 'ph_test%')->orderBy('id_public')->get(['id', 'id_public', 'nom', 'photo_facade'])
            ->filter(fn (object $p): bool => preg_match('/^ph_test\d{2}$/', $p->id_public) === 1)->values();
        $assurances = DB::table('assurances')->whereIn('id_public', self::ASSURANCES_TEST)->whereNotIn('slug', self::ASSURANCES_PROTEGEES)
            ->orderBy('id_public')->get(['id', 'id_public', 'nom']);
        $p = $pharmacies->pluck('id')->all();
        $a = $assurances->pluck('id')->all();

        // L'adresse de l'admin de test vient de la configuration : on exige aussi le nom donné par le seeder.
        $comptesTest = DB::table('users')
            ->where(fn ($q) => $q->where('email', 'like', '%@sospharma.test')
                ->orWhere(fn ($r) => $r->where('email', (string) config('sospharma.seed.admin_email'))->where('nom', self::NOM_ADMIN_TEST)))
            ->orderBy('email')->get(['id', 'email', 'actif']);
        // Un compte de test qui a fait des relevés est gardé, désactivé : le relevé ne peut pas perdre son auteur.
        $auteurs = DB::table('releves')->whereIn('agent_id', $comptesTest->pluck('id'))->distinct()->pluck('agent_id')->all();
        [$aDesactiver, $comptes] = $comptesTest->partition(fn (object $c): bool => in_array($c->id, $auteurs, true));
        $comptes = $comptes->values();
        $u = $comptes->pluck('id')->all();
        $morph = (new User)->getMorphClass();
        $aDesactiver = $aDesactiver->filter(fn (object $c): bool => (bool) $c->actif
            || DB::table('personal_access_tokens')->where('tokenable_type', $morph)->where('tokenable_id', $c->id)->exists())->values();

        // Tours : celui du seeder, et ceux qui n'avaient que des pharmacies de test (vides une fois elles retirées).
        $toursMarques = DB::table('tours_garde')->where('id_public', self::TOUR_TEST)->pluck('id')->all();
        $toursTouches = DB::table('gardes')->whereIn('pharmacie_id', $p)->whereNotIn('tour_garde_id', $toursMarques)->distinct()->pluck('tour_garde_id')->all();
        $toursMixtes = DB::table('gardes')->whereIn('tour_garde_id', $toursTouches)->whereNotIn('pharmacie_id', $p)->distinct()->pluck('tour_garde_id')->all();
        $toursVides = array_values(array_diff($toursTouches, $toursMixtes));
        $t = array_merge($toursMarques, $toursVides);
        $tours = DB::table('tours_garde')->whereIn('id', $t)->orderBy('debut')->get(['id', 'id_public', 'debut']);

        $nomsPharmacies = fn (array $ids): string => $this->exemples(DB::table('pharmacies')->whereIn('id', $ids)->orderBy('nom')->pluck('nom'));

        $tables = [
            'pharmacies' => ['nombre' => count($p), 'exemples' => $this->exemples($pharmacies->pluck('nom'))],
            'horaires' => ['nombre' => DB::table('horaires')->whereIn('pharmacie_id', $p)->count(), 'exemples' => ''],
            'telephones_pharmacie' => ['nombre' => DB::table('telephones_pharmacie')->whereIn('pharmacie_id', $p)->count(), 'exemples' => ''],
            'pharmacie_assurances' => ['nombre' => DB::table('pharmacie_assurances')->where(fn ($q) => $q->whereIn('pharmacie_id', $p)->orWhereIn('assurance_id', $a))->count(), 'exemples' => ''],
            'membres_pharmacie' => ['nombre' => DB::table('membres_pharmacie')->where(fn ($q) => $q->whereIn('pharmacie_id', $p)->orWhereIn('user_id', $u))->count(), 'exemples' => ''],
            'favoris' => ['nombre' => DB::table('favoris')->whereIn('pharmacie_id', $p)->count(), 'exemples' => ''],
            'signalements' => ['nombre' => DB::table('signalements')->whereIn('pharmacie_id', $p)->count(), 'exemples' => ''],
            'gardes' => ['nombre' => DB::table('gardes')->where(fn ($q) => $q->whereIn('pharmacie_id', $p)->orWhereIn('tour_garde_id', $t))->count(), 'exemples' => ''],
            'tours_garde' => ['nombre' => count($t), 'exemples' => $this->exemples($tours->map(fn (object $tour): string => $tour->id_public.' du '.substr((string) $tour->debut, 0, 10)))],
            'assurances' => ['nombre' => count($a), 'exemples' => $this->exemples($assurances->pluck('nom'))],
            'appareil_assurances' => ['nombre' => DB::table('appareil_assurances')->whereIn('assurance_id', $a)->count(), 'exemples' => ''],
            'users' => ['nombre' => count($u), 'exemples' => $this->exemples($comptes->pluck('email'))],
            'compte_villes' => ['nombre' => DB::table('compte_villes')->whereIn('user_id', $u)->count(), 'exemples' => ''],
            'personal_access_tokens' => ['nombre' => DB::table('personal_access_tokens')->where('tokenable_type', $morph)->whereIn('tokenable_id', array_merge($u, $aDesactiver->pluck('id')->all()))->count(), 'exemples' => ''],
        ];

        $reellesAvecAssuranceTest = DB::table('pharmacie_assurances')->whereIn('assurance_id', $a)->whereNotIn('pharmacie_id', $p)->distinct()->pluck('pharmacie_id')->all();
        $liens = [
            'Pharmacies réelles : assurance fictive retirée' => ['nombre' => count($reellesAvecAssuranceTest), 'exemples' => $nomsPharmacies($reellesAvecAssuranceTest)],
            'Appareils : assurance fictive retirée de leur profil' => ['nombre' => DB::table('appareil_assurances')->whereIn('assurance_id', $a)->distinct()->count('appareil_id'), 'exemples' => ''],
            'Appareils : favori de test retiré' => ['nombre' => DB::table('favoris')->whereIn('pharmacie_id', $p)->distinct()->count('appareil_id'), 'exemples' => ''],
            'Tours réels : gardes de test retirées' => ['nombre' => count($toursMixtes), 'exemples' => $this->exemples(DB::table('tours_garde')->whereIn('id', $toursMixtes)->pluck('id_public'))],
            'Relevés détachés d\'une pharmacie de test' => ['nombre' => DB::table('releves')->whereIn('pharmacie_id', $p)->count(), 'exemples' => ''],
            'Propositions d\'assurance détachées' => ['nombre' => DB::table('propositions_assurance')->where(fn ($q) => $q->whereIn('pharmacie_id', $p)->orWhereIn('assurance_id', $a))->count(), 'exemples' => ''],
            'Tours réels : saisis ou validés par un compte de test' => ['nombre' => DB::table('tours_garde')->whereNotIn('id', $t)->where(fn ($q) => $q->whereIn('saisi_par', $u)->orWhereIn('valide_par', $u))->count(), 'exemples' => ''],
            'Comptes de test gardés désactivés (auteurs de relevés)' => ['nombre' => $aDesactiver->count(), 'exemples' => $this->exemples($aDesactiver->pluck('email'))],
        ];

        return [
            'pharmacies' => $pharmacies,
            'assurances' => $assurances,
            'tours' => $tours,
            'comptes' => $comptes,
            'comptes_desactives' => $aDesactiver,
            'photos' => $pharmacies->pluck('photo_facade')->filter()->values()->all(),
            'tables' => $tables,
            'liens' => $liens,
            'a_retirer' => array_sum(array_column($tables, 'nombre')) + $aDesactiver->count(),
        ];
    }

    /** @param array<string, mixed> $inventaire */
    private function retirer(array $inventaire): void
    {
        $p = $inventaire['pharmacies']->pluck('id')->all();
        $a = $inventaire['assurances']->pluck('id')->all();
        $t = $inventaire['tours']->pluck('id')->all();
        $u = $inventaire['comptes']->pluck('id')->all();
        $desactives = $inventaire['comptes_desactives']->pluck('id')->all();
        $morph = (new User)->getMorphClass();

        // Gardes et signalements bloquent la suppression d'une pharmacie (restrict) : d'abord eux.
        DB::table('gardes')->where(fn ($q) => $q->whereIn('pharmacie_id', $p)->orWhereIn('tour_garde_id', $t))->delete();
        DB::table('tours_garde')->whereIn('id', $t)->delete();
        DB::table('signalements')->whereIn('pharmacie_id', $p)->delete();
        DB::table('favoris')->whereIn('pharmacie_id', $p)->delete();
        DB::table('pharmacie_assurances')->where(fn ($q) => $q->whereIn('pharmacie_id', $p)->orWhereIn('assurance_id', $a))->delete();
        DB::table('appareil_assurances')->whereIn('assurance_id', $a)->delete();
        DB::table('horaires')->whereIn('pharmacie_id', $p)->delete();
        DB::table('telephones_pharmacie')->whereIn('pharmacie_id', $p)->delete();
        DB::table('membres_pharmacie')->where(fn ($q) => $q->whereIn('pharmacie_id', $p)->orWhereIn('user_id', $u))->delete();

        // Données réelles : on garde la ligne, on retire le lien.
        DB::table('releves')->whereIn('pharmacie_id', $p)->update(['pharmacie_id' => null]);
        DB::table('releves_photos')->whereIn('chemin_public', $inventaire['photos'])->update(['chemin_public' => null, 'publiee' => false]);
        DB::table('propositions_assurance')->whereIn('pharmacie_id', $p)->update(['pharmacie_id' => null]);
        DB::table('propositions_assurance')->whereIn('assurance_id', $a)->update(['assurance_id' => null]);

        DB::table('pharmacies')->whereIn('id', $p)->delete();
        DB::table('assurances')->whereIn('id', $a)->delete();

        DB::table('personal_access_tokens')->where('tokenable_type', $morph)->whereIn('tokenable_id', array_merge($u, $desactives))->delete();
        DB::table('sessions')->whereIn('user_id', $u)->delete();
        DB::table('compte_villes')->whereIn('user_id', $u)->delete();
        // Support ne pose pas de clé étrangère : on retire le lien à la main. Les autres « traité par » passent à null.
        DB::table('messages_support')->whereIn('traite_par', $u)->update(['traite_par' => null]);
        DB::table('users')->whereIn('id', $u)->delete();
        DB::table('users')->whereIn('id', $desactives)->update(['actif' => false]);
    }

    /** @param array<string, mixed> $inventaire */
    private function afficher(array $inventaire, bool $simulation): void
    {
        $this->line($simulation ? 'Simulation : voici ce qui serait retiré (rien n\'est écrit).' : 'Données de test trouvées :');
        $this->table(['Table', 'Lignes retirées', 'Exemples'], collect($inventaire['tables'])
            ->map(fn (array $l, string $table): array => [$table, $l['nombre'], $l['exemples']])->values()->all());
        if ($inventaire['photos'] !== []) {
            $this->line(count($inventaire['photos']).' photo(s) de façade supprimée(s) du disque public.');
        }
        $this->table(['Données réelles gardées, lien retiré', 'Nombre', 'Exemples'], collect($inventaire['liens'])
            ->map(fn (array $l, string $libelle): array => [$libelle, $l['nombre'], $l['exemples']])->values()->all());
    }

    /** @param Collection<int, mixed> $valeurs */
    private function exemples(Collection $valeurs): string
    {
        $exemples = $valeurs->take(3)->implode(', ');

        return $valeurs->count() > 3 ? $exemples.'… (+'.($valeurs->count() - 3).')' : $exemples;
    }
}
