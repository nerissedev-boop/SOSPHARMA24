<?php

declare(strict_types=1);

namespace App\Modules\Notifications\Services;

use App\Modules\Territoire\Contrats\UtilisateursVilles;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Comptage anonyme des téléphones : installations (table appareils) et actifs (activite_appareils,
 * un jour d'utilisation par ligne). Une réinstallation compte comme une nouvelle installation.
 */
final class StatistiquesUtilisateurs implements UtilisateursVilles
{
    public const PAR_JOUR = 'jour';

    public const PAR_SEMAINE = 'semaine';

    public const PAR_MOIS = 'mois';

    public const REGROUPEMENTS = [self::PAR_JOUR, self::PAR_SEMAINE, self::PAR_MOIS];

    /**
     * @return array{
     *     periode: array{du: string, au: string, regroupement: string},
     *     totaux: array{installations: int, actifs_jour: int, actifs_7_jours: int, actifs_30_jours: int, par_plateforme: array{android: int, ios: int, inconnue: int}},
     *     series: list<array{debut: string, installations: int, actifs: int, actifs_android: int, actifs_ios: int}>
     * }
     */
    public function calculer(CarbonImmutable $du, CarbonImmutable $au, string $regroupement, ?int $villeId): array
    {
        $parPlateforme = ['android' => 0, 'ios' => 0, 'inconnue' => 0];
        $installees = $this->appareils($villeId)
            ->where('created_at', '<', $au->addDay()->toDateTimeString())
            ->selectRaw('plateforme, COUNT(*) AS n')
            ->groupBy('plateforme')
            ->get();
        foreach ($installees as $ligne) {
            $parPlateforme[$ligne->plateforme ?? 'inconnue'] = (int) $ligne->n;
        }

        return [
            'periode' => ['du' => $du->toDateString(), 'au' => $au->toDateString(), 'regroupement' => $regroupement],
            'totaux' => [
                'installations' => array_sum($parPlateforme),
                'actifs_jour' => $this->actifs($villeId, $au, $au),
                'actifs_7_jours' => $this->actifs($villeId, $au->subDays(6), $au),
                'actifs_30_jours' => $this->actifs($villeId, $au->subDays(29), $au),
                'par_plateforme' => $parPlateforme,
            ],
            'series' => $this->series($du, $au, $regroupement, $villeId),
        ];
    }

    /** @return list<array{debut: string, installations: int, actifs: int, actifs_android: int, actifs_ios: int}> */
    private function series(CarbonImmutable $du, CarbonImmutable $au, string $regroupement, ?int $villeId): array
    {
        $periodes = $this->periodes($du, $au, $regroupement);
        $series = [];
        foreach ($periodes as [$debut]) {
            $series[$debut->toDateString()] = ['debut' => $debut->toDateString(), 'installations' => 0, 'actifs' => 0, 'actifs_android' => 0, 'actifs_ios' => 0];
        }

        // Par jour, la colonne suffit ; par semaine ou par mois, chaque jour est rangé dans sa période par un CASE
        // (portable MySQL et SQLite), pour compter les appareils distincts sur toute la période en une requête.
        if ($regroupement === self::PAR_JOUR) {
            [$jourActivite, $liaisonsActivite] = ['a.jour', []];
            [$jourCreation, $liaisonsCreation] = ['DATE(created_at)', []];
        } else {
            [$jourActivite, $liaisonsActivite] = $this->rangement('a.jour >= ? AND a.jour <= ?', $periodes, fn (CarbonInterface $d, CarbonInterface $f): array => [$d->toDateString(), $f->toDateString()]);
            [$jourCreation, $liaisonsCreation] = $this->rangement('created_at >= ? AND created_at < ?', $periodes, fn (CarbonInterface $d, CarbonInterface $f): array => [$d->toDateTimeString(), $f->addDay()->toDateTimeString()]);
        }

        $actifs = DB::table('activite_appareils as a')
            ->join('appareils as ap', 'ap.id', '=', 'a.appareil_id')
            ->when($villeId !== null, fn (Builder $q) => $q->where('ap.ville_id', $villeId))
            ->whereBetween('a.jour', [$du->toDateString(), $au->toDateString()])
            ->selectRaw("{$jourActivite} AS debut, ap.plateforme AS plateforme, COUNT(DISTINCT a.appareil_id) AS n", $liaisonsActivite)
            ->groupBy('debut', 'ap.plateforme')
            ->get();
        foreach ($actifs as $ligne) {
            $cle = substr((string) $ligne->debut, 0, 10);
            $series[$cle]['actifs'] += (int) $ligne->n;
            if ($ligne->plateforme === 'android' || $ligne->plateforme === 'ios') {
                $series[$cle]['actifs_'.$ligne->plateforme] += (int) $ligne->n;
            }
        }

        $installations = $this->appareils($villeId)
            ->where('created_at', '>=', $du->toDateTimeString())
            ->where('created_at', '<', $au->addDay()->toDateTimeString())
            ->selectRaw("{$jourCreation} AS debut, COUNT(*) AS n", $liaisonsCreation)
            ->groupBy('debut')
            ->get();
        foreach ($installations as $ligne) {
            $series[substr((string) $ligne->debut, 0, 10)]['installations'] = (int) $ligne->n;
        }

        return array_values($series);
    }

    /**
     * Périodes successives de `du` à `au` : jours, semaines du lundi au dimanche ou mois civils,
     * la première et la dernière coupées aux bornes demandées.
     *
     * @return list<array{0: CarbonImmutable, 1: CarbonImmutable}>
     */
    private function periodes(CarbonImmutable $du, CarbonImmutable $au, string $regroupement): array
    {
        $periodes = [];
        for ($debut = $du; $debut->lessThanOrEqualTo($au); $debut = $fin->addDay()) {
            $fin = match ($regroupement) {
                self::PAR_SEMAINE => $debut->endOfWeek(CarbonInterface::SUNDAY)->startOfDay(),
                self::PAR_MOIS => $debut->endOfMonth()->startOfDay(),
                default => $debut,
            };
            $fin = $fin->min($au);
            $periodes[] = [$debut, $fin];
        }

        return $periodes;
    }

    /**
     * @param  list<array{0: CarbonImmutable, 1: CarbonImmutable}>  $periodes
     * @param  callable(CarbonImmutable, CarbonImmutable): array{0: string, 1: string}  $bornes
     * @return array{0: string, 1: list<string>}
     */
    private function rangement(string $condition, array $periodes, callable $bornes): array
    {
        $liaisons = [];
        foreach ($periodes as [$debut, $fin]) {
            [$depuis, $jusqua] = $bornes($debut, $fin);
            array_push($liaisons, $depuis, $jusqua, $debut->toDateString());
        }

        return ['CASE '.str_repeat("WHEN {$condition} THEN ? ", count($periodes)).'END', $liaisons];
    }

    /**
     * Les mêmes totaux, pour toutes les villes à la fois (tableau des villes du back-office) :
     * une requête pour les installations, une pour les actifs sur 7 et 30 jours.
     */
    public function utilisateursParVille(array $villeIds, CarbonImmutable $jour): array
    {
        $resultat = array_fill_keys($villeIds, ['installations' => 0, 'actifs_7_jours' => 0, 'actifs_30_jours' => 0]);
        if ($villeIds === []) {
            return $resultat;
        }

        $installations = DB::table('appareils')
            ->whereIn('ville_id', $villeIds)
            ->where('created_at', '<', $jour->addDay()->toDateTimeString())
            ->selectRaw('ville_id, COUNT(*) AS n')
            ->groupBy('ville_id')
            ->pluck('n', 'ville_id');
        foreach ($installations as $villeId => $n) {
            $resultat[(int) $villeId]['installations'] = (int) $n;
        }

        // COUNT(DISTINCT CASE …) : les deux fenêtres en une lecture, portable MySQL et SQLite.
        $actifs = DB::table('activite_appareils as a')
            ->join('appareils as ap', 'ap.id', '=', 'a.appareil_id')
            ->whereIn('ap.ville_id', $villeIds)
            ->whereBetween('a.jour', [$jour->subDays(29)->toDateString(), $jour->toDateString()])
            ->selectRaw(
                'ap.ville_id AS ville_id, COUNT(DISTINCT a.appareil_id) AS actifs_30, COUNT(DISTINCT CASE WHEN a.jour >= ? THEN a.appareil_id END) AS actifs_7',
                [$jour->subDays(6)->toDateString()],
            )
            ->groupBy('ap.ville_id')
            ->get();
        foreach ($actifs as $ligne) {
            $resultat[(int) $ligne->ville_id]['actifs_7_jours'] = (int) $ligne->actifs_7;
            $resultat[(int) $ligne->ville_id]['actifs_30_jours'] = (int) $ligne->actifs_30;
        }

        return $resultat;
    }

    private function actifs(?int $villeId, CarbonImmutable $du, CarbonImmutable $au): int
    {
        return DB::table('activite_appareils as a')
            ->join('appareils as ap', 'ap.id', '=', 'a.appareil_id')
            ->when($villeId !== null, fn (Builder $q) => $q->where('ap.ville_id', $villeId))
            ->whereBetween('a.jour', [$du->toDateString(), $au->toDateString()])
            ->distinct()
            ->count('a.appareil_id');
    }

    private function appareils(?int $villeId): Builder
    {
        return DB::table('appareils')->when($villeId !== null, fn (Builder $q) => $q->where('ville_id', $villeId));
    }
}
