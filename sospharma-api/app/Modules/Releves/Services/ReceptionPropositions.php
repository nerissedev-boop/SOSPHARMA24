<?php

declare(strict_types=1);

namespace App\Modules\Releves\Services;

use App\Commun\Erreurs\DonneesInvalides;
use App\Commun\Geo\Distance;
use App\Commun\Support\Dates;
use App\Modules\Pharmacies\Contrats\EditionFichesPharmacies;
use App\Modules\Pharmacies\Contrats\FichePharmacie;
use App\Modules\Releves\Enums\OrigineReleve;
use App\Modules\Releves\Enums\StatutReleve;
use App\Modules\Releves\Enums\TypePhoto;
use App\Modules\Releves\Enums\TypeReleve;
use App\Modules\Releves\Exceptions\MiseAJourDejaEnVerification;
use App\Modules\Releves\Models\Releve;
use App\Modules\Territoire\Exceptions\ZoneNonCouverte;
use App\Modules\Territoire\Models\Ville;
use App\Modules\Territoire\Services\ZoneDepuisPosition;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;

/**
 * Propositions de pharmacies par les usagers, sans compte : un relevé d'origine « public » rattaché à l'appareil.
 * Pharmacie manquante : nom, téléphone, position et façade. Fiche à mettre à jour : façade, adresse et horaires
 * (jamais le téléphone). Jamais les gardes.
 */
final class ReceptionPropositions
{
    /** Écart maximal entre le repère et la position du téléphone : l'usager doit être devant la pharmacie. */
    public const ECART_MAX_M = 100;

    /** Mise à jour : au-delà de cet écart avec la position de la fiche, l'équipe est alertée. */
    public const ECART_FICHE_ALERTE_M = 100;

    /** Refus, si la position de la fiche a été mesurée sur place. */
    private const ECART_FICHE_CONFIRMEE_MAX_M = 200;

    /** Refus, si elle vient d'OSM, d'un import ou d'une saisie : elle peut être fausse de plusieurs centaines de mètres. */
    private const ECART_FICHE_APPROXIMATIVE_MAX_M = 2000;

    private const AVANCE_HORLOGE_MAX_MIN = 15;

    public function __construct(
        private readonly ZoneDepuisPosition $zones,
        private readonly EditionFichesPharmacies $fiches,
    ) {}

    /**
     * @param  array<string, mixed>  $donnees  validées par EnvoyerPropositionRequest
     * @return array{releve: Releve, cree: bool}
     */
    public function recevoir(int $appareilId, array $donnees): array
    {
        $identifiant = (string) $donnees['identifiant'];
        $existant = $this->existant($appareilId, $identifiant);
        if ($existant !== null) {
            return ['releve' => $existant, 'cree' => false];
        }

        $lat = (float) $donnees['latitude'];
        $lng = (float) $donnees['longitude'];
        $ecart = Distance::metres($lat, $lng, (float) $donnees['gps_latitude'], (float) $donnees['gps_longitude']);
        if ($ecart > self::ECART_MAX_M) {
            throw new DonneesInvalides('', ['latitude' => ['Le repère est à plus de '.self::ECART_MAX_M.' m de votre position : envoyez la proposition depuis la pharmacie.']]);
        }

        $propose = ! empty($donnees['pharmacie'])
            ? $this->miseAJour($appareilId, $donnees, $lat, $lng)
            : $this->creation($donnees, $lat, $lng);

        try {
            $releve = Releve::query()->create($propose + [
                'identifiant_client' => $identifiant,
                'origine' => OrigineReleve::Public,
                'appareil_id' => $appareilId,
                'latitude' => round($lat, 6),
                'longitude' => round($lng, 6),
                'precision_m' => (float) $donnees['precision_m'],
                'ajustement_m' => $ecart,
                'position_simulee' => isset($donnees['position_simulee']) ? (bool) $donnees['position_simulee'] : null,
                'statut' => StatutReleve::Envoye,
                'releve_le' => $this->releveLe((string) $donnees['releve_le']),
                'recu_le' => now(),
            ]);
        } catch (UniqueConstraintViolationException $e) {
            $existant = $this->existant($appareilId, $identifiant);
            if ($existant === null) {
                throw $e;
            }

            return ['releve' => $existant, 'cree' => false];
        }

        return ['releve' => $releve->load(['photos', 'ville']), 'cree' => true];
    }

    /**
     * @param  array<string, mixed>  $donnees
     * @return array<string, mixed>
     */
    private function creation(array $donnees, float $lat, float $lng): array
    {
        $zone = $this->zones->chercher($lat, $lng)
            ?? throw new ZoneNonCouverte('Cette position n\'est pas encore couverte par SOS Pharma 24.');

        $champs = ['nom' => trim((string) $donnees['nom'])];
        if ($zone->quartier !== null) {
            $champs['quartier'] = $zone->quartier->nom;
        }
        if (! empty($donnees['telephone'])) {
            $champs['telephone'] = (string) $donnees['telephone'];
        }

        return [
            'type' => TypeReleve::Creation,
            'ville_id' => $zone->ville->id,
            'champs' => $champs,
            'doublons_ecartes' => array_values(array_unique(array_map('strval', (array) ($donnees['doublons_ecartes'] ?? [])))) ?: null,
        ];
    }

    /**
     * Le relevé suit la ville de la fiche, pas celle de la position : c'est son éditeur qui la valide.
     *
     * @param  array<string, mixed>  $donnees
     * @return array<string, mixed>
     */
    private function miseAJour(int $appareilId, array $donnees, float $lat, float $lng): array
    {
        $fiche = $this->fiches->parIdPublic((string) $donnees['pharmacie']);
        if ($fiche === null || ! $fiche->actif) {
            throw new DonneesInvalides('', ['pharmacie' => ['Cette pharmacie n\'est plus dans l\'annuaire.']]);
        }

        $dejaEnVerification = Releve::query()
            ->where('appareil_id', $appareilId)
            ->where('pharmacie_id', $fiche->id)
            ->where('statut', StatutReleve::Envoye->value)
            ->whereHas('photos', fn ($r) => $r->where('type', TypePhoto::Facade->value))
            ->exists();
        if ($dejaEnVerification) {
            throw new MiseAJourDejaEnVerification;
        }

        $champs = [];
        if (! empty($donnees['adresse'])) {
            $champs['adresse'] = trim((string) $donnees['adresse']);
        }
        if (isset($donnees['horaires'])) {
            $champs['horaires'] = array_values(array_map(fn (array $plage): array => [
                'jour' => (int) $plage['jour'],
                'ouverture' => (string) $plage['ouverture'],
                'fermeture' => (string) $plage['fermeture'],
            ], (array) $donnees['horaires']));
            if ($fiche->h24) {
                // Sinon la fiche resterait « ouverte » jour et nuit malgré ses horaires. L'équipe voit ce changement et peut l'écarter.
                $champs['h24'] = false;
            }
        }

        return [
            'type' => TypeReleve::MiseAJour,
            'ville_id' => $fiche->villeId,
            'pharmacie_id' => $fiche->id,
            'champs' => $champs,
            'ecart_fiche_m' => $this->ecartAvecFiche($fiche, $lat, $lng),
        ];
    }

    /** Distance entre la photo et la fiche ; null si la fiche n'a pas de position. Refuse une photo prise trop loin. */
    private function ecartAvecFiche(FichePharmacie $fiche, float $lat, float $lng): ?int
    {
        if ($fiche->latitude === null || $fiche->longitude === null) {
            // Sans position connue, la ville est le seul repère ; hors de toute commune, l'équipe tranche.
            $ville = $this->zones->chercher($lat, $lng)?->ville;
            if ($ville !== null && $ville->id !== $fiche->villeId) {
                $attendue = (string) Ville::query()->whereKey($fiche->villeId)->value('nom');

                throw new DonneesInvalides('', ['latitude' => ["Votre photo a été prise à {$ville->nom}, mais cette pharmacie est à {$attendue}. Vérifiez que c'est la bonne fiche, puis reprenez la photo devant la pharmacie."]]);
            }

            return null;
        }

        $ecart = Distance::metres($lat, $lng, $fiche->latitude, $fiche->longitude);
        if ($fiche->positionConfirmeeLe !== null && $ecart > self::ECART_FICHE_CONFIRMEE_MAX_M) {
            throw new DonneesInvalides('', ['latitude' => ['Votre photo a été prise à '.self::enClair($ecart).' de cette pharmacie. Rapprochez-vous, puis reprenez la photo devant la façade.']]);
        }
        if ($ecart > self::ECART_FICHE_APPROXIMATIVE_MAX_M) {
            throw new DonneesInvalides('', ['latitude' => ['Votre photo a été prise à '.self::enClair($ecart).' de cette pharmacie. Vérifiez que c\'est la bonne fiche, puis reprenez la photo devant la façade.']]);
        }

        return $ecart;
    }

    /** « 250 m », « 2,4 km » */
    private static function enClair(int $metres): string
    {
        return $metres < 1000 ? "{$metres} m" : number_format($metres / 1000, 1, ',', ' ').' km';
    }

    /**
     * Fiabilité d'un appareil : propositions acceptées et refusées. Calculée sur la table des relevés,
     * sans dépendre du module Notifications qui possède les appareils.
     *
     * @return array{acceptees: int, refusees: int}
     */
    public static function fiabilite(int $appareilId): array
    {
        $parStatut = Releve::query()
            ->where('origine', OrigineReleve::Public->value)
            ->where('appareil_id', $appareilId)
            ->whereIn('statut', [StatutReleve::Valide->value, StatutReleve::Rejete->value])
            ->selectRaw('statut, count(*) as nombre')
            ->groupBy('statut')
            ->pluck('nombre', 'statut');

        return [
            'acceptees' => (int) ($parStatut[StatutReleve::Valide->value] ?? 0),
            'refusees' => (int) ($parStatut[StatutReleve::Rejete->value] ?? 0),
        ];
    }

    private function existant(int $appareilId, string $identifiant): ?Releve
    {
        return Releve::query()->where('appareil_id', $appareilId)->where('identifiant_client', $identifiant)->with(['photos', 'ville'])->first();
    }

    private function releveLe(string $valeur): CarbonImmutable
    {
        $date = Dates::depuisIso($valeur);
        if ($date->greaterThan(Dates::maintenant()->addMinutes(self::AVANCE_HORLOGE_MAX_MIN))) {
            throw new DonneesInvalides('', ['releve_le' => ['La date est dans le futur : vérifiez l\'heure du téléphone.']]);
        }

        return $date;
    }
}
