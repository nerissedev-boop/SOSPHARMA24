<?php

declare(strict_types=1);

namespace App\Commun\Fichiers;

use App\Commun\Erreurs\ServiceExterneIndisponible;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Fichiers publics d'une photo de façade, servis tels quels aux téléphones : la photo réduite et sa vignette.
 * Seul point d'écriture, partagé par le back-office (Pharmacies) et la validation des relevés (Releves).
 *
 * Le nom dit si la vignette existe : « …-1000.jpg » va avec « …-320.jpg ». Une photo d'avant cette règle, ou
 * que le serveur n'a pas su réduire, garde un nom sans ce suffixe : elle n'a pas de vignette.
 */
final class PhotosFacadesPubliques
{
    public const DISQUE = 'public';

    public const DOSSIER = 'pharmacies/facades';

    public const LARGEUR = 1000;

    public const LARGEUR_VIGNETTE = 320;

    /** Hauteur au plus, en proportion de la largeur : une photo en portrait reste nette sur toute la largeur de l'écran. */
    private const RATIO_HAUTEUR_MAX = 1.4;

    private const QUALITE = 80;

    /**
     * Écrit la photo réduite et sa vignette, en JPEG. Sans GD, l'image est gardée telle quelle, sans vignette.
     *
     * @return string chemin de la photo sur le disque public
     */
    public function enregistrer(string $contenu, string $extension, string $idPublicPharmacie): string
    {
        $base = self::DOSSIER.'/'.$idPublicPharmacie.'-'.bin2hex(random_bytes(6));
        $tailles = $this->reduire($contenu);
        $fichiers = $tailles === null
            ? [$base.'.'.$extension => $contenu]
            : [$base.self::suffixe(self::LARGEUR) => $tailles[0], $base.self::suffixe(self::LARGEUR_VIGNETTE) => $tailles[1]];

        try {
            foreach ($fichiers as $chemin => $octets) {
                if (Storage::disk(self::DISQUE)->put($chemin, $octets) === false) {
                    throw new \RuntimeException('Écriture refusée : '.$chemin);
                }
            }
        } catch (Throwable $e) {
            $this->supprimer((string) array_key_first($fichiers));
            Log::error('Photo de façade non enregistrée', ['pharmacie' => $idPublicPharmacie, 'erreur' => $e->getMessage()]);

            throw new ServiceExterneIndisponible('La photo de façade n\'a pas pu être enregistrée. Réessayez.', null, $e);
        }

        return (string) array_key_first($fichiers);
    }

    /** Supprime la photo et sa vignette. Non bloquant : un échec est journalisé, le fichier reste à nettoyer. */
    public function supprimer(string $chemin): void
    {
        try {
            Storage::disk(self::DISQUE)->delete(array_values(array_filter([$chemin, self::vignette($chemin)])));
        } catch (Throwable $e) {
            Log::warning('Fichier de façade non supprimé', ['chemin' => $chemin, 'erreur' => $e->getMessage()]);
        }
    }

    /** Chemin de la vignette, ou null si cette photo n'en a pas. */
    public static function vignette(string $chemin): ?string
    {
        $suffixe = self::suffixe(self::LARGEUR);

        return str_ends_with($chemin, $suffixe)
            ? substr($chemin, 0, -strlen($suffixe)).self::suffixe(self::LARGEUR_VIGNETTE)
            : null;
    }

    private static function suffixe(int $largeur): string
    {
        return '-'.$largeur.'.jpg';
    }

    /** @return array{0: string, 1: string}|null photo et vignette ; null si GD manque ou ne lit pas l'image */
    private function reduire(string $contenu): ?array
    {
        if (! function_exists('imagecreatefromstring')) {
            Log::warning('Photo de façade non réduite : GD absent de ce serveur.');

            return null;
        }
        $image = @imagecreatefromstring($contenu);
        if ($image === false) {
            Log::warning('Photo de façade non réduite : image illisible par GD.');

            return null;
        }

        return [$this->jpeg($image, self::LARGEUR), $this->jpeg($image, self::LARGEUR_VIGNETTE)];
    }

    private function jpeg(\GdImage $source, int $largeurMax): string
    {
        [$l, $h] = [imagesx($source), imagesy($source)];
        // Jamais agrandie.
        $echelle = min(1, $largeurMax / $l, $largeurMax * self::RATIO_HAUTEUR_MAX / $h);
        $largeur = max(1, (int) round($l * $echelle));
        $hauteur = max(1, (int) round($h * $echelle));

        $image = imagecreatetruecolor($largeur, $hauteur);
        // Le JPEG n'a pas de transparence : fond blanc plutôt que noir pour un PNG détouré.
        imagefill($image, 0, 0, (int) imagecolorallocate($image, 255, 255, 255));
        imagecopyresampled($image, $source, 0, 0, 0, 0, $largeur, $hauteur, $l, $h);
        imageinterlace($image, true);

        ob_start();
        try {
            imagejpeg($image, null, self::QUALITE);

            return (string) ob_get_contents();
        } finally {
            ob_end_clean();
        }
    }
}
