<?php

declare(strict_types=1);

namespace App\Modules\Pharmacies\Services;

use App\Commun\Geo\Distance;
use App\Commun\Support\LecteurCsv;
use App\Commun\Support\NumerosTelephone;
use App\Modules\Pharmacies\Enums\OrigineTelephone;
use App\Modules\Pharmacies\Models\Assurance;
use App\Modules\Pharmacies\Models\Pharmacie;
use App\Modules\Pharmacies\Models\TelephonePharmacie;
use App\Modules\Territoire\Models\Ville;
use App\Modules\Territoire\Models\Zone;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Throwable;

/**
 * Remplissage de l'annuaire d'une ville par CSV : la pharmacie existe, on la met à jour ; sinon, on la crée.
 *
 * Seule la colonne `nom` est obligatoire. Facultatives : id;adresse;quartier;commune (ou zone : nom ou identifiant zo_…);telephone;whatsapp;
 * latitude;longitude;h24;services;assurances (services et assurances séparés par « | », assurances en slugs).
 *
 * Téléphones : plusieurs numéros par cellule, séparés par « / » ou « | », lus par NumerosTelephone avec l'indicatif
 * du pays ; le premier est le principal. Un numéro coupé (« 27 / 23 22 85 02 ») ou au début inhabituel est gardé
 * avec un avertissement « à vérifier » ; seul un morceau illisible met la ligne en erreur, en le citant.
 * Le numéro de la colonne `whatsapp` rejoint la liste, marqué WhatsApp sans confirmation.
 *
 * Fiche existante, dans la ville choisie, cherchée dans cet ordre :
 *  1. colonne `id` (ph_…) ;
 *  2. un des numéros de la ligne parmi ceux des fiches (10 derniers chiffres) ; plusieurs fiches : ligne ambiguë ;
 *  3. même nom (sans « pharmacie », accents, etc.), départagé par la commune ou une position à moins de 300 m.
 * Plusieurs fiches possibles : la ligne est « ambiguë » et n'est pas appliquée (ajouter la colonne `id`).
 *
 * Mise à jour : seules les cellules remplies remplacent la fiche (une cellule vide n'efface rien) ;
 * les numéros et les assurances s'ajoutent à ceux déjà connus, le principal ne change pas.
 * Une ligne en erreur est écartée, les autres sont appliquées. `simulation` : même bilan, rien n'est enregistré.
 *
 * Aperçu : `valeurs.telephone` est le premier numéro lu, `valeurs.telephones` la liste complète ; dans `changements`,
 * « telephones » signale des numéros ajoutés (`avant.telephones` : ceux de la fiche) et « whatsapp » un numéro
 * ajouté ou marqué WhatsApp. Après l'import, `pharmacie` donne aussi la fiche créée.
 * Deux lignes à créer qui partagent un numéro, ou le même nom dans la même commune : la seconde est en erreur.
 *
 * `listeGarde` : le fichier est la liste de garde de l'Ordre (module Gardes), qui n'est pas l'annuaire de l'équipe.
 * Une fiche reconnue n'est que complétée : numéros ajoutés, pharmacien, adresse, quartier, commune et position seulement s'ils
 * manquent. La colonne `h24` est ignorée : la liste met « oui » à chaque pharmacie de garde, ce que porte déjà le tour.
 */
final class ImportPharmacies
{
    public const COLONNES = ['nom'];

    public const CREER = 'creer';

    public const METTRE_A_JOUR = 'mettre_a_jour';

    public const INCHANGEE = 'inchangee';

    public const AMBIGUE = 'ambigue';

    public const ERREUR = 'erreur';

    /** Ligne retirée à la main dans l'aperçu : lue pour l'affichage, jamais appliquée. */
    public const RETIREE = 'retiree';

    public const ADRESSE_INCONNUE = 'Adresse à vérifier';

    private const RAYON_MEME_NOM_M = 300;

    private const MOTS_VIDES = [
        'pharmacie', 'pharma', 'phcie', 'pcie', 'grande', 'la', 'le', 'les', 'de', 'du', 'des', 'l', 'd', 'et', 'nouvelle', 'sarl', 'sa',
    ];

    private const CHAMPS = ['nom', 'pharmacien', 'adresse', 'quartier', 'latitude', 'longitude', 'h24', 'services'];

    /** @var Collection<int, Pharmacie> */
    private Collection $fiches;

    /** @var array<string, list<int>> 10 derniers chiffres → id des fiches qui ont ce numéro */
    private array $parNumero = [];

    private NumerosTelephone $numeros;

    private bool $listeGarde = false;

    /** @var array<string, int> 10 derniers chiffres, ou « nom|commune », d'une fiche à créer → sa ligne */
    private array $aCreer = [];

    public function __construct(
        private readonly GestionPharmacies $gestion,
        private readonly TelephonesPharmacie $telephones,
    ) {}

    /**
     * @return array{simulation: bool, creees: int, mises_a_jour: int, inchangees: int, ambigues: int, erreurs: int,
     *     lignes: list<array<string, mixed>>}
     */
    /**
     * @param  list<int>  $exclure  numéros de ligne retirés dans l'aperçu
     * @param  bool  $listeGarde  fichier de la liste de garde (module Gardes) : fiche reconnue seulement complétée
     */
    public function importer(Ville $ville, UploadedFile $fichier, bool $simulation = false, array $exclure = [], bool $listeGarde = false): array
    {
        return $this->importerLignes($ville, LecteurCsv::lire($fichier, self::COLONNES), $simulation, $exclure, $listeGarde);
    }

    /**
     * Mêmes règles qu'importer(), sur des lignes déjà lues (liste de garde de plusieurs villes, répartie ville par ville).
     *
     * @param  list<array{ligne: int, valeurs: array<string, string>}>  $lignes  comme LecteurCsv::lire()
     * @param  list<int>  $exclure
     * @return array{simulation: bool, creees: int, mises_a_jour: int, inchangees: int, ambigues: int, erreurs: int,
     *     retirees: int, lignes: list<array<string, mixed>>}
     */
    public function importerLignes(Ville $ville, array $lignes, bool $simulation = false, array $exclure = [], bool $listeGarde = false): array
    {
        $this->listeGarde = $listeGarde;
        $this->aCreer = [];
        $ville->loadMissing('pays');
        $this->numeros = NumerosTelephone::pour((string) ($ville->pays->indicatif ?? ''));
        $assurances = Assurance::query()->actives()->where('pays_id', $ville->pays_id)->pluck('id', 'slug');
        $zones = Zone::query()->where('ville_id', $ville->id)->get(['id', 'id_public', 'nom'])
            ->flatMap(fn (Zone $z) => [$z->id_public => $z, mb_strtolower($z->nom) => $z, self::cle($z->nom) => $z]);
        $this->fiches = Pharmacie::query()->where('ville_id', $ville->id)->with(['assurances', 'zone', 'telephones'])->get();
        $this->parNumero = [];
        foreach ($this->fiches as $fiche) {
            foreach ($fiche->telephones as $telephone) {
                $cle = NumerosTelephone::dixChiffres($telephone->numero);
                if ($cle !== null) {
                    $this->parNumero[$cle][] = $fiche->id;
                }
            }
        }

        $plan = [];
        $dejaVues = [];
        $retirees = array_flip($exclure);
        foreach ($lignes as ['ligne' => $numero, 'valeurs' => $v]) {
            if (isset($retirees[$numero])) {
                // Pas de rapprochement : la ligne ne « prend » aucune fiche aux lignes suivantes.
                $plan[] = ['ligne' => $numero, 'nom' => $v['nom'], 'action' => self::RETIREE, 'pharmacie' => null, 'methode' => null, 'changements' => [], 'messages' => ["Retirée avant l'import."]];

                continue;
            }
            $plan[] = $this->planifier($numero, $v, $ville, $assurances->all(), $zones->all(), $dejaVues);
        }

        if (! $simulation) {
            $this->appliquer($plan, $ville);
        }
        $this->listeGarde = false;

        $compte = fn (string $action): int => count(array_filter($plan, fn (array $l): bool => $l['action'] === $action));

        return [
            'simulation' => $simulation,
            'creees' => $compte(self::CREER),
            'mises_a_jour' => $compte(self::METTRE_A_JOUR),
            'inchangees' => $compte(self::INCHANGEE),
            'ambigues' => $compte(self::AMBIGUE),
            'erreurs' => $compte(self::ERREUR),
            'retirees' => $compte(self::RETIREE),
            'lignes' => array_map(fn (array $l): array => array_diff_key($l, ['donnees' => 1, 'assurances_ids' => 1, 'fiche' => 1, 'numeros' => 1, 'whatsapps' => 1]), $plan),
        ];
    }

    /**
     * @param  array<string, string>  $v
     * @param  array<string, int>  $assurances  slug → id
     * @param  array<string, Zone>  $zones
     * @param  array<int, int>  $dejaVues  id de fiche → ligne qui l'a déjà prise
     * @return array<string, mixed>
     */
    private function planifier(int $numero, array $v, Ville $ville, array $assurances, array $zones, array &$dejaVues): array
    {
        $ligne = ['ligne' => $numero, 'nom' => $v['nom'], 'action' => self::ERREUR, 'pharmacie' => null, 'methode' => null, 'changements' => [], 'messages' => []];

        $telephones = $this->numeros->lire($v['telephone'] ?? '');
        $whatsapps = $this->numeros->lire($v['whatsapp'] ?? '');
        $ligne['messages'] = array_merge($telephones->avertissements, $whatsapps->avertissements);

        $donnees = array_filter([
            'nom' => $v['nom'],
            'pharmacien' => trim((string) preg_replace('/\s+/u', ' ', $v['pharmacien'] ?? '')),
            'adresse' => $v['adresse'] ?? '',
            'quartier' => $v['quartier'] ?? '',
            'latitude' => str_replace(',', '.', $v['latitude'] ?? ''),
            'longitude' => str_replace(',', '.', $v['longitude'] ?? ''),
        ], fn (string $s): bool => $s !== '');
        $h24 = $this->listeGarde ? '' : mb_strtolower(trim($v['h24'] ?? ''));
        if ($h24 !== '') {
            $donnees['h24'] = in_array($h24, ['1', 'oui', 'true', 'vrai', 'o', 'x'], true);
        }
        $services = self::liste($v['services'] ?? '');
        if ($services !== []) {
            $donnees['services'] = $services;
        }

        $messages = Validator::make($donnees, [
            'nom' => ['required', 'string', 'max:150'],
            'pharmacien' => ['sometimes', 'string', 'max:120'],
            'adresse' => ['sometimes', 'string', 'max:255'],
            'quartier' => ['sometimes', 'string', 'max:100'],
            'latitude' => ['sometimes', 'required_with:longitude', 'numeric', 'between:-90,90'],
            'longitude' => ['sometimes', 'required_with:latitude', 'numeric', 'between:-180,180'],
        ])->errors()->all();
        foreach ($telephones->illisibles as $morceau) {
            $messages[] = "Téléphone illisible : « {$morceau} ».";
        }
        foreach ($whatsapps->illisibles as $morceau) {
            $messages[] = "WhatsApp illisible : « {$morceau} ».";
        }

        $zone = null;
        $nomZone = trim(($v['commune'] ?? '') !== '' ? $v['commune'] : ($v['zone'] ?? ''));
        if ($nomZone !== '') {
            $zone = $zones[$nomZone] ?? $zones[mb_strtolower($nomZone)] ?? $zones[self::cle($nomZone)] ?? null;
            if ($zone === null) {
                $messages[] = "Commune inconnue dans {$ville->nom} : {$nomZone}.";
            }
        }

        $assurancesIds = [];
        foreach (array_map('mb_strtolower', self::liste($v['assurances'] ?? '')) as $slug) {
            if (! isset($assurances[$slug])) {
                $messages[] = "Assurance inconnue dans le référentiel du pays : {$slug}.";
            } else {
                $assurancesIds[] = (int) $assurances[$slug];
            }
        }

        // Ce qui a été lu dans le fichier, pour l'aperçu de l'écran (téléphones déjà au format +225…).
        $ligne['valeurs'] = [
            'pharmacien' => $donnees['pharmacien'] ?? null,
            'adresse' => $donnees['adresse'] ?? null,
            'quartier' => $donnees['quartier'] ?? null,
            'commune' => $zone?->nom ?? ($nomZone !== '' ? $nomZone : null),
            'telephone' => $telephones->numeros[0] ?? null,
            'telephones' => $telephones->numeros,
            'whatsapp' => $whatsapps->numeros[0] ?? null,
            'position' => isset($donnees['latitude'], $donnees['longitude']) ? ['lat' => (float) $donnees['latitude'], 'lng' => (float) $donnees['longitude']] : null,
            'h24' => $donnees['h24'] ?? null,
            'services' => $donnees['services'] ?? [],
            'assurances' => self::liste($v['assurances'] ?? ''),
        ];

        if ($messages !== []) {
            return ['messages' => array_merge($messages, $ligne['messages'])] + $ligne;
        }
        $ligne['numeros'] = $telephones->numeros;
        $ligne['whatsapps'] = $whatsapps->numeros;

        $lat = isset($donnees['latitude']) ? (float) $donnees['latitude'] : null;
        $lng = isset($donnees['longitude']) ? (float) $donnees['longitude'] : null;
        [$fiche, $methode, $alerte] = $this->chercher(trim($v['id'] ?? ''), $donnees, array_merge($telephones->numeros, $whatsapps->numeros), $zone, $lat, $lng);
        if ($alerte !== null) {
            $ligne['messages'][] = $alerte;
        }

        if ($fiche === false) {
            return ['action' => self::AMBIGUE, 'methode' => $methode] + $ligne;
        }
        if ($fiche === null && $methode === 'id') {
            return ['messages' => ["Aucune fiche {$v['id']} dans {$ville->nom}."]] + $ligne;
        }

        if ($fiche !== null) {
            if (isset($dejaVues[$fiche->id])) {
                return ['messages' => ["Même fiche que la ligne {$dejaVues[$fiche->id]} : ligne écartée."], 'pharmacie' => self::resume($fiche)] + $ligne;
            }
            $dejaVues[$fiche->id] = $numero;
            $changements = $this->changements($fiche, $donnees, $telephones->numeros, $whatsapps->numeros, $zone, $this->listeGarde ? [] : $assurancesIds);
            if ($this->listeGarde) {
                $changements = self::manquants($fiche, $changements);
            }
            // Une position mesurée sur place prime sur le tableur (Excel peut aussi arrondir les coordonnées) :
            // l'équipe la change depuis la fiche, case « vérifiée sur place » comprise.
            if (in_array('position', $changements, true) && $fiche->position_confirmee_le !== null) {
                $changements = array_values(array_diff($changements, ['position']));
                $ligne['messages'][] = 'Position confirmée sur place : les coordonnées du fichier sont ignorées.';
            }
            if (! $fiche->actif) {
                $ligne['messages'][] = 'Fiche désactivée : elle reste masquée dans l\'app.';
            }

            return [
                'action' => $changements === [] ? self::INCHANGEE : self::METTRE_A_JOUR,
                'pharmacie' => self::resume($fiche),
                // L'écran propose de la réactiver (PATCH /admin/pharmacies/{id}) : l'import ne le fait jamais seul.
                'desactivee' => ! $fiche->actif,
                'methode' => $methode,
                'changements' => $changements,
                'avant' => self::avant($fiche, $changements),
                'fiche' => $fiche,
                // Seuls les champs qui changent sont écrits (la commune n'est recalculée que si elle ou la position bouge).
                'donnees' => array_intersect_key(
                    $donnees + ($zone !== null ? ['zone' => $zone->id_public] : []),
                    array_flip(array_merge($changements, in_array('position', $changements, true) ? ['latitude', 'longitude'] : [])),
                ),
                'assurances_ids' => $assurancesIds,
            ] + $ligne;
        }

        $cles = array_map(fn (string $n): string => (string) NumerosTelephone::dixChiffres($n), array_merge($telephones->numeros, $whatsapps->numeros));
        if (self::cleNom((string) $donnees['nom']) !== '') {
            $cles[] = self::cleNom((string) $donnees['nom']).'|'.($zone?->id ?? '');
        }
        foreach ($cles as $cle) {
            if ($cle !== '' && isset($this->aCreer[$cle])) {
                return ['messages' => ["Même pharmacie que la ligne {$this->aCreer[$cle]} : ligne écartée."]] + $ligne;
            }
        }
        foreach ($cles as $cle) {
            $this->aCreer[$cle] = $numero;
        }

        if (! isset($donnees['adresse'])) {
            $ligne['messages'][] = 'Sans adresse : « '.self::ADRESSE_INCONNUE.' ».';
        }
        if ($lat === null) {
            $ligne['messages'][] = 'Sans position : « Position à confirmer » dans l\'app.';
        }

        return [
            'action' => self::CREER,
            'donnees' => $donnees + ['adresse' => self::ADRESSE_INCONNUE] + ($zone !== null ? ['zone' => $zone->id_public] : []),
            'assurances_ids' => $assurancesIds,
        ] + $ligne;
    }

    /**
     * @param  array<string, mixed>  $donnees
     * @param  list<string>  $numeros  téléphones et WhatsApp de la ligne
     * @return array{0: Pharmacie|null|false, 1: string|null, 2: string|null} [fiche (false = ambiguë), méthode, alerte]
     */
    private function chercher(string $id, array $donnees, array $numeros, ?Zone $zone, ?float $lat, ?float $lng): array
    {
        if ($id !== '') {
            return [$this->fiches->firstWhere('id_public', $id), 'id', null];
        }

        $cle = self::cleNom((string) $donnees['nom']);
        $ids = [];
        foreach ($numeros as $numero) {
            foreach ($this->parNumero[NumerosTelephone::dixChiffres($numero) ?? ''] ?? [] as $idFiche) {
                $ids[$idFiche] = true;
            }
        }
        $memeNumero = self::activesDAbord($this->fiches->filter(fn (Pharmacie $p): bool => isset($ids[$p->id])));
        if ($memeNumero->count() === 1) {
            $fiche = $memeNumero->first();
            $alerte = self::cleNom($fiche->nom) !== $cle ? "Trouvée par le téléphone, mais nommée « {$fiche->nom} » dans l'annuaire." : null;

            return [$fiche, 'telephone', $alerte];
        }
        if ($memeNumero->count() > 1) {
            return [false, 'telephone', 'Ces numéros sont sur '.$memeNumero->count().' fiches : '.$memeNumero->map(fn (Pharmacie $p): string => $p->id_public)->implode(', ').'. Ajoutez la colonne id.'];
        }

        if ($cle === '') {
            return [null, null, null];
        }
        $memeNom = $this->fiches->filter(fn (Pharmacie $p): bool => self::cleNom($p->nom) === $cle);
        if ($zone !== null && $memeNom->count() > 1) {
            $memeNom = $memeNom->filter(fn (Pharmacie $p): bool => (int) $p->zone_id === $zone->id || $p->zone_id === null);
        }
        if ($lat !== null && $lng !== null) {
            $memeNom = $memeNom->filter(fn (Pharmacie $p): bool => ! $p->aUnePosition()
                || Distance::metres($lat, $lng, (float) $p->lat(), (float) $p->lng()) <= self::RAYON_MEME_NOM_M);
        } elseif ($zone !== null) {
            $memeNom = $memeNom->filter(fn (Pharmacie $p): bool => (int) $p->zone_id === $zone->id || $p->zone_id === null);
        }

        $memeNom = self::activesDAbord($memeNom);

        return match ($memeNom->count()) {
            0 => [null, null, null],
            1 => [$memeNom->first(), 'nom', null],
            default => [false, 'nom', $memeNom->count().' fiches portent ce nom : '.$memeNom->map(fn (Pharmacie $p): string => $p->id_public)->implode(', ').'. Ajoutez la colonne id.'],
        };
    }

    /**
     * Un doublon désactivé ne rend pas la ligne ambiguë : s'il reste des fiches actives, seules elles comptent.
     * Une fiche désactivée seule reste reconnue, pour ne pas la recréer.
     *
     * @param  Collection<int, Pharmacie>  $fiches
     * @return Collection<int, Pharmacie>
     */
    private static function activesDAbord(Collection $fiches): Collection
    {
        $actives = $fiches->filter(fn (Pharmacie $p): bool => (bool) $p->actif);

        return $actives->isNotEmpty() ? $actives : $fiches;
    }

    /**
     * @param  array<string, mixed>  $donnees
     * @param  list<string>  $telephones
     * @param  list<string>  $whatsapps
     * @param  list<int>  $assurancesIds
     * @return list<string>
     */
    private function changements(Pharmacie $fiche, array $donnees, array $telephones, array $whatsapps, ?Zone $zone, array $assurancesIds): array
    {
        $changes = [];
        foreach (self::CHAMPS as $champ) {
            if (! array_key_exists($champ, $donnees)) {
                continue;
            }
            $actuel = $fiche->getAttribute($champ);
            $nouveau = $donnees[$champ];
            $different = match ($champ) {
                'latitude', 'longitude' => $actuel === null || abs((float) $actuel - (float) $nouveau) > 0.000001,
                'h24' => (bool) $actuel !== $nouveau,
                'services' => array_values((array) $actuel) !== $nouveau,
                // « Etoile » pour « Pharmacie de l'Étoile » : même pharmacie, on garde le nom de l'annuaire.
                'nom' => self::cleNom((string) $actuel) !== self::cleNom((string) $nouveau),
                // « 12eme » / « 12EME », tiret long / court, point final : même adresse, rien à réécrire.
                'adresse', 'quartier', 'pharmacien' => self::cle((string) $actuel) !== self::cle((string) $nouveau),
                default => (string) $actuel !== (string) $nouveau,
            };
            if ($different) {
                $changes[] = $champ;
            }
        }
        if ($zone !== null && (int) $fiche->zone_id !== $zone->id) {
            $changes[] = 'zone';
        }
        $connues = $fiche->assurances->pluck('id')->all();
        if (array_diff($assurancesIds, $connues) !== []) {
            $changes[] = 'assurances';
        }
        $numeros = $fiche->telephones->pluck('numero')->all();
        if (array_diff($telephones, $numeros) !== []) {
            $changes[] = 'telephones';
        }
        // Un numéro déjà marqué, ou dont une personne a confirmé qu'il n'a pas WhatsApp, reste tel quel.
        $tranches = $fiche->telephones->filter(fn (TelephonePharmacie $t): bool => $t->whatsapp || $t->whatsapp_confirme_le !== null)->pluck('numero')->all();
        if (array_diff($whatsapps, $tranches) !== []) {
            $changes[] = 'whatsapp';
        }

        return array_values(array_unique(array_map(fn (string $c): string => in_array($c, ['latitude', 'longitude'], true) ? 'position' : $c, $changes)));
    }

    /** @param  list<array<string, mixed>>  $plan  les lignes créées reçoivent leur fiche (`pharmacie`) */
    private function appliquer(array &$plan, Ville $ville): void
    {
        try {
            DB::transaction(function () use (&$plan, $ville): void {
                foreach ($plan as &$l) {
                    if ($l['action'] === self::CREER) {
                        $donnees = $l['donnees'];
                        $localisation = $this->gestion->localiser($donnees + ['ville' => $ville->id_public, 'latitude' => null, 'longitude' => null], null);
                        unset($donnees['zone']);
                        $fiche = Pharmacie::query()->create($donnees + $localisation);
                        $l['pharmacie'] = self::resume($fiche);
                        $this->ajouterAssurances($fiche, $l['assurances_ids']);
                        $this->ajouterNumeros($fiche, $l['numeros'], $l['whatsapps']);
                    } elseif ($l['action'] === self::METTRE_A_JOUR) {
                        /** @var Pharmacie $fiche */
                        $fiche = $l['fiche'];
                        $donnees = $l['donnees'];
                        // Commune recalculée (position ou commune changée) : toujours dans la ville de l'import.
                        // Sans elle, une position tombée dans une commune d'une autre ville y déplacerait la fiche.
                        if (array_intersect(array_keys($donnees), ['zone', 'latitude', 'longitude']) !== []) {
                            $donnees['ville'] = $ville->id_public;
                        }
                        $this->gestion->modifier($fiche, $donnees);
                        $this->ajouterAssurances($fiche, $l['assurances_ids']);
                        $this->ajouterNumeros($fiche, $l['numeros'], $l['whatsapps']);
                    }
                }
            });
        } catch (Throwable $e) {
            Log::error('Import de pharmacies annulé', ['ville' => $ville->id_public, 'erreur' => $e->getMessage()]);

            throw $e;
        }
    }

    /** @param  list<int>  $ids */
    private function ajouterAssurances(Pharmacie $fiche, array $ids): void
    {
        if ($ids !== []) {
            $fiche->assurances()->syncWithoutDetaching(array_fill_keys($ids, ['tiers_payant' => false]));
        }
    }

    /**
     * @param  list<string>  $telephones
     * @param  list<string>  $whatsapps
     */
    private function ajouterNumeros(Pharmacie $fiche, array $telephones, array $whatsapps): void
    {
        $origine = $this->listeGarde ? OrigineTelephone::ListeGarde : OrigineTelephone::Import;
        $this->telephones->ajouter($fiche, $telephones, $origine);
        foreach ($whatsapps as $numero) {
            $this->telephones->ajouterWhatsapp($fiche, $numero, $origine);
        }
    }

    /**
     * Liste de garde : seuls les numéros et ce qui manque à la fiche ; un nom ou une adresse déjà saisis ne bougent pas.
     *
     * @param  list<string>  $changements
     * @return list<string>
     */
    private static function manquants(Pharmacie $fiche, array $changements): array
    {
        return array_values(array_filter($changements, fn (string $champ): bool => match ($champ) {
            'telephones', 'whatsapp' => true,
            'adresse' => in_array($fiche->adresse, [null, '', self::ADRESSE_INCONNUE], true),
            'quartier' => in_array($fiche->quartier, [null, ''], true),
            'pharmacien' => in_array($fiche->pharmacien, [null, ''], true),
            'zone' => $fiche->zone_id === null,
            'position' => ! $fiche->aUnePosition(),
            default => false,
        }));
    }

    /**
     * Valeur actuelle de la fiche pour chaque champ qui va changer (aperçu « avant → après »).
     *
     * @param  list<string>  $changements
     * @return array<string, mixed>
     */
    private static function avant(Pharmacie $fiche, array $changements): array
    {
        $avant = [];
        foreach ($changements as $champ) {
            $avant[$champ] = match ($champ) {
                'position' => $fiche->aUnePosition() ? ['lat' => $fiche->lat(), 'lng' => $fiche->lng()] : null,
                'zone' => $fiche->zone?->nom,
                'assurances' => $fiche->assurances->pluck('nom')->values()->all(),
                'h24' => (bool) $fiche->h24,
                'services' => array_values((array) $fiche->services),
                'telephones' => $fiche->telephones->pluck('numero')->values()->all(),
                default => $fiche->getAttribute($champ),
            };
        }

        return $avant;
    }

    /** @return array{id: string, nom: string} */
    private static function resume(Pharmacie $p): array
    {
        return ['id' => $p->id_public, 'nom' => $p->nom];
    }

    /** « Pharmacie St Pierre (Nouvelle) » → « saint pierre » */
    private static function cleNom(string $nom): string
    {
        $mots = preg_split('/[^a-z0-9]+/', Str::lower(Str::ascii($nom)), -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $mots = array_map(fn (string $m): string => $m === 'st' ? 'saint' : ($m === 'ste' ? 'sainte' : $m), $mots);

        return implode(' ', array_values(array_diff($mots, self::MOTS_VIDES)));
    }

    private static function cle(string $nom): string
    {
        return preg_replace('/[^a-z0-9]/', '', Str::lower(Str::ascii($nom))) ?? '';
    }

    /** @return list<string> */
    private static function liste(string $valeur): array
    {
        return array_values(array_filter(array_map('trim', explode('|', $valeur)), fn (string $s): bool => $s !== ''));
    }
}
