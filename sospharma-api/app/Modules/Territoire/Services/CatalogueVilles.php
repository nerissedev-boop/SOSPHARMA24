<?php

declare(strict_types=1);

namespace App\Modules\Territoire\Services;

use App\Modules\Territoire\Models\Ville;

/**
 * Villes connues d'un pays, avec leur centre : remplit le formulaire « Ajouter une ville » du back-office.
 * Elles ne sont pas en base tant que l'équipe ne les a pas créées : l'app n'annonce que des villes suivies.
 *
 * Source : OpenStreetMap (place = city ou town, plus Azaguié et Bayota), © les contributeurs d'OpenStreetMap,
 * ODbL, relevé le 26 déc. 2026. Les communes d'Abidjan n'y sont pas.
 */
final class CatalogueVilles
{
    /** code du pays => nom => [latitude, longitude] */
    private const VILLES = [
        'CI' => [
            'Abengourou' => [6.726904, -3.496843],
            'Aboisso' => [5.467490, -3.206616],
            'Adiaké' => [5.286843, -3.302007],
            'Adzopé' => [6.105834, -3.864041],
            'Agboville' => [5.930733, -4.213133],
            'Agnibilékrou' => [7.127994, -3.201532],
            'Akoupé' => [6.381524, -3.885904],
            'Alépé' => [5.496609, -3.663890],
            'Aniassué' => [6.655423, -3.681856],
            'Aprompronou' => [7.001295, -3.360362],
            'Assinie-Mafia' => [5.135077, -3.291662],
            'Attiégouakro' => [6.776015, -5.117803],
            'Attinguié' => [5.467386, -4.185492],
            'Ayamé' => [5.606019, -3.157192],
            'Azaguié' => [5.632776, -4.085551],
            'Banabo' => [6.702097, -4.290520],
            'Bangolo' => [7.011904, -7.486761],
            'Bayota' => [6.464774, -5.954267],
            'Belleville' => [6.875355, -6.849375],
            'Béoumi' => [7.674538, -5.582732],
            'Bettié' => [6.075442, -3.409578],
            'Biankouma' => [7.738348, -7.612799],
            'Bin-Houyé' => [6.782874, -8.316391],
            'Blapleu' => [7.639266, -7.737858],
            'Bloléquin' => [6.570551, -8.003273],
            'Bocanda' => [7.063065, -4.497248],
            'Bodo' => [5.908037, -4.684577],
            'Bondoukou' => [8.039799, -2.798426],
            'Bongouanou' => [6.647529, -4.204660],
            'Bonon' => [6.926920, -6.044278],
            'Bonoua' => [5.273658, -3.596680],
            'Bonoufla' => [7.127158, -6.477028],
            'Botro' => [7.852544, -5.310371],
            'Bouaflé' => [6.980181, -5.745833],
            'Bouaké' => [7.689021, -5.028355],
            'Bouna' => [9.268722, -2.998985],
            'Boundiali' => [9.523229, -6.482020],
            'Buyo' => [6.250719, -7.005726],
            'Céchi' => [6.246166, -4.420871],
            'Dabakala' => [8.363238, -4.428486],
            'Dabou' => [5.323999, -4.372298],
            'Dadiesso' => [5.503060, -2.830406],
            'Dahiri' => [5.283172, -5.525791],
            'Daloa' => [6.886923, -6.452986],
            'Danané' => [7.263128, -8.154628],
            'Dania' => [7.152399, -6.841613],
            'Daoukro' => [7.057940, -3.966069],
            'Diabo' => [7.788154, -5.170993],
            'Diafla' => [7.421289, -6.866976],
            'Didiévi' => [7.128660, -4.898041],
            'Diégonéfla' => [6.284485, -5.576406],
            'Dimbokro' => [6.649425, -4.704055],
            'Divo' => [5.840533, -5.354905],
            'Doba' => [5.200889, -6.830884],
            'Dogbo' => [4.941942, -7.043555],
            'Doropo' => [9.809519, -3.345876],
            'Doukouya' => [6.426130, -5.558948],
            'Duékoué' => [6.745305, -7.343267],
            'Ferkéssédougou' => [9.593978, -5.197595],
            'Foumbolo' => [8.642128, -4.647723],
            'Fresco' => [5.104185, -5.586082],
            'Fronan' => [8.211488, -5.130288],
            'Gabiadji' => [5.020141, -6.558889],
            'Gadouan' => [6.675402, -6.154243],
            'Gagnoa' => [6.133479, -5.951099],
            'Gbolouville' => [5.791424, -4.664057],
            'Gohitafla' => [7.490584, -5.879955],
            'Gomon' => [5.724248, -4.439478],
            'Gonaté' => [6.901150, -6.243696],
            'Goudi' => [6.122204, -5.103106],
            'Gouéya' => [10.312568, -6.934993],
            'Grand-Bassam' => [5.212884, -3.743226],
            'Grand-Béréby' => [4.650759, -6.924735],
            'Grand-Lahou' => [5.250343, -5.002445],
            'Grand-Zattry' => [6.118951, -6.538322],
            'Guépahouo' => [6.472681, -5.706150],
            'Guéyo' => [5.689957, -6.071050],
            'Guibéroua' => [6.238860, -6.171318],
            'Guiglo' => [6.549140, -7.495969],
            'Guitry' => [5.519149, -5.240104],
            'Hermankono Garo' => [5.926913, -5.019653],
            'Hiré' => [6.186368, -5.296010],
            'Iboguhé' => [6.548104, -6.844190],
            'Issia' => [6.487787, -6.588786],
            'Jacqueville' => [5.207651, -4.419512],
            'Kadarvogo' => [10.310895, -5.234936],
            'Kahin-Zarabaon' => [6.913593, -7.631869],
            'Kani' => [8.477253, -6.603275],
            'Kaniasso' => [9.814673, -7.511101],
            'Katiola' => [8.140406, -5.102172],
            'Kong' => [9.148681, -4.610648],
            'Kononfla' => [6.651419, -5.605468],
            'Korhogo' => [9.458070, -5.631629],
            'Kossou' => [7.002285, -5.480233],
            'Kouassi-Kouassikro' => [7.341414, -4.677090],
            'Kouibly' => [7.256817, -7.235397],
            'Koun-Fao' => [7.487999, -3.251754],
            'Kouto' => [9.892731, -6.412761],
            'Krinjabo' => [5.396100, -3.212224],
            'Lakota' => [5.851120, -5.682784],
            'Lataha' => [9.566601, -5.591139],
            'Lessiri' => [5.909730, -6.489165],
            'Lolobo' => [6.957791, -5.265722],
            "M'Batto" => [6.469502, -4.358567],
            "M'Bengué" => [10.001082, -5.900743],
            'Madinani' => [9.610385, -6.943073],
            'Man' => [7.410258, -7.550372],
            'Mankono' => [8.057729, -6.189781],
            'Méagui' => [5.403925, -6.555166],
            'Minignan' => [9.998563, -7.836149],
            'Minoré' => [7.486683, -6.788053],
            "N'Douci" => [5.865103, -4.763067],
            'Napié' => [9.291479, -5.590274],
            'Nassian' => [8.452382, -3.472074],
            'Niakaramandougou' => [8.660690, -5.289414],
            'Niellé' => [10.197901, -5.624935],
            'Niéméné' => [8.454289, -4.688744],
            'Noé' => [5.290414, -2.794451],
            'Odienné' => [9.504431, -7.561942],
            'Okrouyo' => [5.765572, -6.408034],
            'Ouangolodougou' => [9.966279, -5.149917],
            'Oumé' => [6.382394, -5.417571],
            'Ouragahio' => [6.308358, -5.931243],
            'Prikro' => [7.647083, -3.997317],
            'Rubino' => [6.071766, -4.307449],
            'Sago' => [5.267115, -5.916633],
            'Saïoua' => [6.487319, -6.276155],
            'Sakassou' => [7.453481, -5.292349],
            'Samatiguila' => [9.818397, -7.561488],
            'San-Pédro' => [4.758999, -6.646392],
            'Sassandra' => [4.949001, -6.092167],
            'Séguéla' => [7.961411, -6.670235],
            'Séitifla' => [7.440375, -6.718156],
            'Siempurgo' => [9.520774, -6.193739],
            'Sifié' => [7.983909, -6.927318],
            'Sikensi' => [5.671373, -4.575159],
            'Sinématiali' => [9.584079, -5.384030],
            'Sinfra' => [6.616749, -5.908949],
            'Sipilou' => [7.863025, -8.103341],
            'Soubré' => [5.785019, -6.593322],
            'Taabo' => [6.266884, -5.069979],
            'Tabou' => [4.416280, -7.355916],
            'Tafiré' => [9.071473, -5.163760],
            'Taï' => [5.875461, -7.456280],
            'Tanda' => [7.803664, -3.167248],
            'Tengréla' => [10.480836, -6.408403],
            'Tiassalé' => [5.895646, -4.825058],
            "Tié-N'Diékro" => [7.427424, -4.765187],
            'Tiébissou' => [7.158071, -5.225572],
            'Tiéme' => [9.543225, -7.317670],
            'Tiéningboué' => [8.178584, -5.722086],
            'Tortiya' => [8.771071, -5.686865],
            'Touba' => [8.284098, -7.681811],
            'Touih' => [5.260085, -6.533035],
            'Toulépleu' => [6.580899, -8.415017],
            'Toumodi' => [6.560217, -5.016088],
            'Transua' => [7.549502, -3.013661],
            'Vaafla' => [7.415036, -6.647471],
            'Vaou' => [7.443113, -6.991529],
            'Vavoua' => [7.379349, -6.479662],
            'Yakassé-Attobrou' => [6.182467, -3.651228],
            'Yakassé-Féyassé' => [6.960136, -3.412013],
            'Yamoussoukro' => [6.820007, -5.277603],
            'Zagné' => [6.213021, -7.486067],
            'Zouan-Hounien' => [6.919825, -8.208915],
            'Zuénoula' => [7.428021, -6.050035],
        ],
    ];

    /**
     * Villes du catalogue pas encore en base (même désactivées).
     *
     * @return list<array{nom: string, centre: array{lat: float, lng: float}}>
     */
    public function aCreer(string $codePays): array
    {
        $enBase = Ville::query()->whereHas('pays', fn ($r) => $r->where('code', $codePays))->pluck('nom')
            ->mapWithKeys(fn (string $nom): array => [Ville::cleNom($nom) => true]);
        $liste = [];
        foreach (self::VILLES[$codePays] ?? [] as $nom => [$lat, $lng]) {
            if (! isset($enBase[Ville::cleNom($nom)])) {
                $liste[] = ['nom' => $nom, 'centre' => ['lat' => $lat, 'lng' => $lng]];
            }
        }

        return $liste;
    }

    /** Le nom est celui d'une vraie ville : « Tabou » n'est pas une faute pour « Dabou ». */
    public function connait(string $nom): bool
    {
        $cle = Ville::cleNom($nom);
        foreach (self::VILLES as $villes) {
            foreach (array_keys($villes) as $connue) {
                if (Ville::cleNom($connue) === $cle) {
                    return true;
                }
            }
        }

        return false;
    }
}
