<?php

declare(strict_types=1);

namespace App\Modules\Gardes\Services;

use App\Commun\Securite\CompteAvecRole;
use App\Commun\Support\LecteurCsv;
use App\Modules\Pharmacies\Models\Pharmacie;
use App\Modules\Pharmacies\Services\ImportPharmacies;
use App\Modules\Territoire\Models\Ville;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Liste de garde reçue en tableur, au format de l'import des pharmacies (le même fichier passe dans les deux écrans) :
 * chaque ligne est reconnue comme dans l'import des pharmacies, en mode « liste de garde » (la fiche reconnue n'est
 * que complétée), puis toutes les pharmacies reconnues ou créées forment le brouillon de la ville pour la période.
 * Les lignes ambiguës, en erreur ou retirées ne sont ni appliquées ni mises de garde.
 * Sans ville choisie (liste de l'intérieur) : importerPlusieursVilles(), une ville par ligne.
 */
final class ImportListeGardeCsv
{
    /** Lignes qui mettent une pharmacie de garde. */
    private const RETENUES = [ImportPharmacies::CREER, ImportPharmacies::METTRE_A_JOUR, ImportPharmacies::INCHANGEE];

    /** Plusieurs villes : la colonne `commune` porte la ville (ou la commune) de chaque ligne. */
    private const COLONNES_PLUSIEURS_VILLES = ['nom', 'commune'];

    public function __construct(
        private readonly ImportPharmacies $annuaire,
        private readonly BrouillonListeGarde $brouillons,
        private readonly RapprochementListeGarde $rapprochement,
    ) {}

    /**
     * @param  list<int>  $exclure  numéros de ligne retirés dans l'aperçu
     * @return array<string, mixed> bilan de l'import des pharmacies, plus premier_jour, dernier_jour et tour
     */
    public function importer(
        Ville $ville,
        UploadedFile $fichier,
        CarbonImmutable $premierJour,
        CarbonImmutable $dernierJour,
        ?CompteAvecRole $auteur,
        bool $simulation = false,
        array $exclure = [],
    ): array {
        if ($simulation) {
            $bilan = $this->annuaire->importer($ville, $fichier, true, $exclure, listeGarde: true);

            return $this->bilan($bilan, $premierJour, $dernierJour, $this->brouillons->apercu($ville->id, count($this->retenues($bilan)), $premierJour, $dernierJour));
        }

        $bilan = DB::transaction(function () use ($ville, $fichier, $exclure, $premierJour, $dernierJour, $auteur): array {
            $bilan = $this->annuaire->importer($ville, $fichier, false, $exclure, listeGarde: true);
            $ids = Pharmacie::query()->whereIn('id_public', $this->retenues($bilan))->pluck('id')->all();

            return $this->bilan($bilan, $premierJour, $dernierJour, $this->brouillons->remplir($ville->id, $ids, $premierJour, $dernierJour, $auteur));
        });

        Log::info('Liste de garde importée depuis un tableur', [
            'ville' => $ville->id_public,
            'tour' => $bilan['tour']['tour'],
            'etat' => $bilan['tour']['etat'],
            'gardes' => $bilan['tour']['gardes'],
            'creees' => $bilan['creees'],
            'ambigues' => $bilan['ambigues'],
            'erreurs' => $bilan['erreurs'],
            'compte_id' => $auteur?->idInterne(),
        ]);

        return $bilan;
    }

    /**
     * Liste de plusieurs villes (celle de l'intérieur) : la colonne `commune` désigne pour chaque ligne une ville en base
     * (« Bouaké », rangée dans la commune Bouaké si la ville en a une) ou une commune (« Songon », rattachée à sa ville).
     * Les lignes de chaque ville passent dans l'import
     * des pharmacies de cette ville, et chaque ville reçoit son brouillon pour la période. Une ligne dont la ville est
     * vide ou inconnue est en erreur ; une ville sans aucune pharmacie retenue n'a pas de brouillon.
     *
     * @param  list<int>  $exclure  numéros de ligne retirés dans l'aperçu
     * @param  array<string, string>  $remplacements  ville mal écrite dans le fichier → nom en base
     * @return array<string, mixed> bilan de l'import des pharmacies (chaque ligne porte `ville`), plus premier_jour,
     *                              dernier_jour, tours (un par ville) et villes_inconnues (à créer ou à corriger)
     */
    public function importerPlusieursVilles(
        UploadedFile $fichier,
        CarbonImmutable $premierJour,
        CarbonImmutable $dernierJour,
        ?CompteAvecRole $auteur,
        bool $simulation = false,
        array $exclure = [],
        array $remplacements = [],
    ): array {
        $lignes = LecteurCsv::lire($fichier, self::COLONNES_PLUSIEURS_VILLES);
        $retirees = array_flip($exclure);
        $corrections = [];
        foreach ($remplacements as $de => $par) {
            $corrections[LectureListeGarde::cle((string) $de)] = $par;
        }

        /** @var array<int, list<array{ligne: int, valeurs: array<string, string>}>> $parVille */
        $parVille = [];
        $horsVille = [];
        /** @var array<string, array{nom: string, lignes: int, suggestion: string|null}> $inconnues */
        $inconnues = [];
        foreach ($lignes as $ligne) {
            $nom = trim($ligne['valeurs']['commune']);
            $cle = LectureListeGarde::cle($nom);
            $section = $nom !== '' ? $this->rapprochement->section($corrections[$cle] ?? $nom) : null;
            if ($section === null) {
                if ($cle !== '' && ! isset($retirees[$ligne['ligne']])) {
                    $inconnues[$cle] ??= ['nom' => $nom, 'lignes' => 0, 'suggestion' => $this->rapprochement->nomRessemblant($nom)];
                    $inconnues[$cle]['lignes']++;
                }
                $horsVille[] = $this->ligneSansVille($ligne['ligne'], $ligne['valeurs']['nom'], $nom, isset($retirees[$ligne['ligne']]));

                continue;
            }
            // Ville nommée dans la colonne commune : sa commune du même nom (ville de l'intérieur), sinon aucune.
            if ($section['zone'] === null) {
                $ligne['valeurs']['commune'] = $this->rapprochement->communeDuMemeNom($section['ville'])?->id_public ?? '';
            } else {
                $ligne['valeurs']['commune'] = $corrections[$cle] ?? $nom;
            }
            $parVille[$section['ville']][] = $ligne;
        }

        $villes = Ville::query()->whereIn('id', array_keys($parVille))->with('pays')->orderBy('nom')->get();
        $traiter = function () use ($villes, $parVille, $simulation, $exclure, $premierJour, $dernierJour, $auteur): array {
            $resultats = [];
            foreach ($villes as $ville) {
                $bilan = $this->annuaire->importerLignes($ville, $parVille[$ville->id], $simulation, $exclure, listeGarde: true);
                $retenues = $this->retenues($bilan);
                $tour = match (true) {
                    $retenues === [] => null,
                    $simulation => $this->brouillons->apercu($ville->id, count($retenues), $premierJour, $dernierJour),
                    default => $this->brouillons->remplir(
                        $ville->id,
                        Pharmacie::query()->whereIn('id_public', $retenues)->pluck('id')->all(),
                        $premierJour,
                        $dernierJour,
                        $auteur,
                    ),
                };
                $resultats[] = [$ville, $bilan, $tour];
            }

            return $resultats;
        };
        $resultats = $simulation ? $traiter() : DB::transaction($traiter);

        $bilan = ['simulation' => $simulation, 'creees' => 0, 'mises_a_jour' => 0, 'inchangees' => 0, 'ambigues' => 0, 'erreurs' => 0, 'retirees' => 0];
        $toutes = [];
        $tours = [];
        foreach ($resultats as [$ville, $bilanVille, $tour]) {
            foreach (array_keys($bilan) as $cle) {
                if ($cle !== 'simulation') {
                    $bilan[$cle] += $bilanVille[$cle];
                }
            }
            foreach ($bilanVille['lignes'] as $ligne) {
                $ligne['ville'] = $ville->nom;
                if (isset($ligne['valeurs']) && $ligne['valeurs']['commune'] === null) {
                    $ligne['valeurs']['commune'] = $ville->nom;
                }
                $toutes[] = $ligne;
            }
            if ($tour !== null) {
                $tours[] = $tour;
            }
        }
        foreach ($horsVille as $ligne) {
            $bilan[$ligne['action'] === ImportPharmacies::RETIREE ? 'retirees' : 'erreurs']++;
            $toutes[] = $ligne;
        }
        usort($toutes, fn (array $a, array $b): int => $a['ligne'] <=> $b['ligne']);

        if (! $simulation) {
            Log::info('Liste de garde de plusieurs villes importée depuis un tableur', [
                'tours' => array_map(fn (array $t): array => ['ville' => $t['ville'], 'tour' => $t['tour'], 'etat' => $t['etat'], 'gardes' => $t['gardes']], $tours),
                'creees' => $bilan['creees'],
                'ambigues' => $bilan['ambigues'],
                'erreurs' => $bilan['erreurs'],
                'compte_id' => $auteur?->idInterne(),
            ]);
        }

        return $bilan + [
            'premier_jour' => $premierJour->toDateString(),
            'dernier_jour' => $dernierJour->toDateString(),
            'tours' => $tours,
            'villes_inconnues' => array_values($inconnues),
            'lignes' => $toutes,
        ];
    }

    /** @return array<string, mixed> ligne de l'aperçu, au format de l'import des pharmacies */
    private function ligneSansVille(int $numero, string $nom, string $section, bool $retiree): array
    {
        $message = match (true) {
            $retiree => "Retirée avant l'import.",
            $section === '' => 'Ville manquante : remplissez la colonne commune.',
            default => "Ville ou commune inconnue : {$section}. Créez-la ou corrigez le nom.",
        };

        return [
            'ligne' => $numero,
            'nom' => $nom,
            'action' => $retiree ? ImportPharmacies::RETIREE : ImportPharmacies::ERREUR,
            'pharmacie' => null,
            'methode' => null,
            'changements' => [],
            'messages' => [$message],
            'ville' => null,
        ];
    }

    /**
     * @param  array<string, mixed>  $bilan
     * @return list<string> identifiants publics des pharmacies à mettre de garde
     */
    private function retenues(array $bilan): array
    {
        return collect($bilan['lignes'])
            ->filter(fn (array $l): bool => in_array($l['action'], self::RETENUES, true))
            // En simulation, une fiche à créer n'a pas encore d'identifiant : on la compte sans le connaître.
            ->map(fn (array $l): string => $l['pharmacie']['id'] ?? 'ligne-'.$l['ligne'])
            ->values()
            ->all();
    }

    /**
     * @param  array<string, mixed>  $bilan
     * @param  array<string, mixed>  $tour
     * @return array<string, mixed>
     */
    private function bilan(array $bilan, CarbonImmutable $premierJour, CarbonImmutable $dernierJour, array $tour): array
    {
        $lignes = $bilan['lignes'];
        unset($bilan['lignes']);

        return $bilan + [
            'premier_jour' => $premierJour->toDateString(),
            'dernier_jour' => $dernierJour->toDateString(),
            'tour' => $tour,
            // Même clé que l'import de plusieurs villes : l'écran lit toujours `tours`.
            'tours' => [$tour],
            'lignes' => $lignes,
        ];
    }
}
