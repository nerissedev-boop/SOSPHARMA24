<?php

declare(strict_types=1);

namespace App\Modules\Gardes\Services;

use App\Commun\Erreurs\DonneesInvalides;
use App\Commun\Securite\CompteAvecRole;
use App\Modules\Pharmacies\Enums\OrigineTelephone;
use App\Modules\Pharmacies\Models\Pharmacie;
use App\Modules\Pharmacies\Services\ImportPharmaciesOsm;
use App\Modules\Pharmacies\Services\TelephonesPharmacie;
use App\Modules\Territoire\Models\Ville;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Import de la liste de garde officielle, après relecture : un brouillon de tour par ville (à
 * contrôler puis publier comme les autres), les fiches inconnues créées en « Position à
 * confirmer », et les fiches existantes complétées sans rien écraser : tous les numéros lus
 * s'ajoutent aux leurs (telephones_completes en donne le nombre), l'adresse seulement si elle manque.
 *
 * Relançable : le brouillon de la même ville et de la même période est remplacé ; un tour déjà
 * publié n'est pas touché.
 */
final class ImportListeGarde
{
    public const RATTACHER = 'rattacher';

    public const CREER = 'creer';

    public const IGNORER = 'ignorer';

    public const ACTIONS = [self::RATTACHER, self::CREER, self::IGNORER];

    /** @var array<int, string> ville → indicatif du pays */
    private array $indicatifs = [];

    public function __construct(
        private readonly RapprochementListeGarde $rapprochement,
        private readonly BrouillonListeGarde $brouillons,
        private readonly TelephonesPharmacie $telephones,
    ) {}

    /**
     * @param  array<int, array{action: string, pharmacie?: string|null}>  $decisions  par rang dans la liste (0, 1…) ; sans décision : action proposée
     * @return array{
     *     premier_jour: string|null, dernier_jour: string|null,
     *     tours: list<array{ville: string, tour: string|null, etat: string, gardes: int, debut: string, fin: string}>,
     *     fiches_creees: int, telephones_completes: int, adresses_completees: int,
     *     ignorees: list<array{rang: int, nom: string, raison: string}>
     * }
     */
    public function importer(
        string $texte,
        array $decisions = [],
        ?CompteAvecRole $auteur = null,
        ?CarbonImmutable $premierJour = null,
        ?CarbonImmutable $dernierJour = null,
        bool $simulation = false,
        bool $annuaireSeulement = false,
    ): array {
        [$liste, $resultats] = $this->rapprochement->analyser($texte);
        $premierJour ??= $liste->premierJour;
        $dernierJour ??= $liste->dernierJour;
        // Annuaire seulement : fiches créées ou complétées, sans tour de garde, la période ne sert pas.
        if ($annuaireSeulement) {
            $premierJour = $dernierJour = null;
        } elseif ($premierJour === null || $dernierJour === null || $dernierJour->lessThan($premierJour)) {
            throw new DonneesInvalides('', ['periode' => ['Période introuvable dans l\'en-tête de la liste : indiquez le premier et le dernier jour.']]);
        }

        $bilan = [
            'premier_jour' => $premierJour?->toDateString(),
            'dernier_jour' => $dernierJour?->toDateString(),
            'tours' => [],
            'fiches_creees' => 0,
            'telephones_completes' => 0,
            'adresses_completees' => 0,
            'ignorees' => [],
        ];

        $travail = function () use ($resultats, $decisions, $auteur, $premierJour, $dernierJour, &$bilan): void {
            /** @var array<int, array<int, true>> $parVille */
            $parVille = [];
            foreach ($resultats as $rang => $resultat) {
                $decision = $decisions[$rang] ?? ['action' => $resultat->actionProposee()];
                $pharmacie = $this->appliquer($rang, $resultat, $decision, $bilan);
                if ($pharmacie !== null) {
                    $parVille[$pharmacie->ville_id][$pharmacie->id] = true;
                }
            }
            if ($premierJour === null || $dernierJour === null) {
                return;
            }
            foreach ($parVille as $villeId => $pharmacies) {
                $bilan['tours'][] = $this->brouillons->remplir($villeId, array_keys($pharmacies), $premierJour, $dernierJour, $auteur);
            }
        };

        if ($simulation) {
            // Même chemin que l'import réel, annulé à la fin : le bilan est exact.
            DB::beginTransaction();
            try {
                $travail();
            } finally {
                DB::rollBack();
            }
        } else {
            DB::transaction($travail);
        }

        return $bilan;
    }

    /**
     * @param  array{action: string, pharmacie?: string|null}  $decision
     * @param  array<string, mixed>  $bilan
     */
    private function appliquer(int $rang, PharmacieRapprochee $resultat, array $decision, array &$bilan): ?Pharmacie
    {
        $entree = $resultat->entree;
        if ($decision['action'] === self::IGNORER) {
            $bilan['ignorees'][] = ['rang' => $rang, 'nom' => $entree->nom, 'raison' => match ($resultat->statut) {
                PharmacieRapprochee::A_VERIFIER => 'à vérifier, non confirmée',
                PharmacieRapprochee::INCONNUE => $resultat->villeId === null ? 'ville absente de la base' : 'écartée',
                default => 'écartée',
            }];

            return null;
        }

        if ($decision['action'] === self::CREER) {
            if ($resultat->villeId === null) {
                $bilan['ignorees'][] = ['rang' => $rang, 'nom' => $entree->nom, 'raison' => 'ville absente de la base'];

                return null;
            }
            $bilan['fiches_creees']++;

            return $this->creerFiche($resultat);
        }

        $pharmacie = isset($decision['pharmacie'])
            ? Pharmacie::query()->actives()->where('id_public', $decision['pharmacie'])->first()
            // Le rapprochement ne charge que quelques colonnes : fiche complète avant de la compléter.
            : $resultat->pharmacie?->fresh();
        if ($pharmacie === null) {
            throw new DonneesInvalides('', ["decisions.{$rang}.pharmacie" => ["Aucune fiche active à rattacher pour « {$entree->nom} »."]]);
        }
        $this->completer($pharmacie, $entree, $bilan);

        return $pharmacie;
    }

    private function creerFiche(PharmacieRapprochee $resultat): Pharmacie
    {
        $entree = $resultat->entree;

        $pharmacie = Pharmacie::query()->create([
            'ville_id' => $resultat->villeId,
            'zone_id' => $resultat->zoneId,
            'nom' => self::nomFiche($entree->nom),
            'pharmacien' => self::pharmacien($entree->pharmacien),
            'adresse' => $entree->repere !== null ? Str::limit($entree->repere, 255, '') : ImportPharmaciesOsm::ADRESSE_INCONNUE,
            // Position à confirmer : la liste n'en donne pas ; un relevé terrain la complétera.
            'latitude' => null,
            'longitude' => null,
            'h24' => false,
            'actif' => true,
        ]);
        $this->telephones->ajouter($pharmacie, $this->numeros($pharmacie->ville_id, $entree), OrigineTelephone::ListeGarde);

        return $pharmacie;
    }

    /**
     * Les numéros de la liste s'ajoutent à ceux de la fiche, sans en retirer ni changer le principal ;
     * l'adresse et le pharmacien ne sont complétés que s'ils manquent.
     */
    private function completer(Pharmacie $pharmacie, EntreeListeGarde $entree, array &$bilan): void
    {
        $bilan['telephones_completes'] += count($this->telephones->ajouter($pharmacie, $this->numeros($pharmacie->ville_id, $entree), OrigineTelephone::ListeGarde));

        $vides = [];
        $pharmacien = self::pharmacien($entree->pharmacien);
        if (in_array($pharmacie->pharmacien, [null, ''], true) && $pharmacien !== null) {
            $vides['pharmacien'] = $pharmacien;
        }
        if ($pharmacie->adresse === ImportPharmaciesOsm::ADRESSE_INCONNUE && $entree->repere !== null) {
            $vides['adresse'] = Str::limit($entree->repere, 255, '');
            $bilan['adresses_completees']++;
        }
        if ($vides !== []) {
            $pharmacie->update($vides);
        }
    }

    /** « M. KOFFI ALAIN » tel que lu dans la liste ; null si le nom manque (« MME - »). */
    public static function pharmacien(?string $lu): ?string
    {
        $lu = trim((string) preg_replace('/\s+/u', ' ', (string) $lu), " \t-/.,");
        $sansTitre = preg_replace('/^(MME|MLLE|MR|M|DR)\b[\s.,]*/iu', '', $lu) ?? '';

        return preg_match('/\p{L}{2,}/u', $sansTitre) === 1 ? Str::limit($lu, 120, '') : null;
    }

    /** « DE L'INDENIE » → « Pharmacie de l'Indenie » ; « ST PIERRE NIMBO » → « Pharmacie St Pierre Nimbo ». */
    public static function nomFiche(string $nom): string
    {
        $petits = ['de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'au', 'aux'];
        $mots = array_map(function (string $mot) use ($petits): string {
            if (in_array($mot, $petits, true)) {
                return $mot;
            }
            if (preg_match("/^([ld]')(.+)$/u", $mot, $m) === 1) {
                return $m[1].Str::ucfirst($m[2]);
            }

            return Str::ucfirst($mot);
        }, preg_split('/\s+/u', Str::lower(trim($nom)), -1, PREG_SPLIT_NO_EMPTY) ?: []);

        return Str::limit('Pharmacie '.implode(' ', $mots), 150, '');
    }

    /** @return list<string> numéros de la liste au format international, dans l'ordre de la liste */
    private function numeros(int $villeId, EntreeListeGarde $entree): array
    {
        if ($entree->telephones === []) {
            return [];
        }
        $indicatif = $this->indicatifs[$villeId] ??= (string) Ville::query()->with('pays')->findOrFail($villeId)->pays->indicatif;

        return array_map(fn (string $national): string => $indicatif.$national, $entree->telephones);
    }
}
