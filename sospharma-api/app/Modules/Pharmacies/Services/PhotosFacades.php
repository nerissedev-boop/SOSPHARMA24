<?php

declare(strict_types=1);

namespace App\Modules\Pharmacies\Services;

use App\Commun\Fichiers\ImageSansMetadonnees;
use App\Commun\Fichiers\PhotosFacadesPubliques;
use App\Commun\Securite\CompteAvecRole;
use App\Modules\Pharmacies\Models\Pharmacie;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Photo de façade posée par l'équipe depuis le back-office, sans passer par un relevé terrain.
 * Même dossier public que les façades des relevés validés ; métadonnées (dont la position GPS) retirées,
 * photo réduite et accompagnée de sa vignette (PhotosFacadesPubliques).
 * Une nouvelle photo remplace la précédente, dont le fichier est supprimé.
 */
final class PhotosFacades
{
    public function __construct(private readonly PhotosFacadesPubliques $fichiers) {}

    public function remplacer(Pharmacie $pharmacie, UploadedFile $fichier, CompteAvecRole $par): Pharmacie
    {
        $image = ImageSansMetadonnees::nettoyer((string) $fichier->getRealPath());
        $chemin = $this->fichiers->enregistrer($image->contenu, $image->extension, $pharmacie->id_public);

        try {
            $ancienne = DB::transaction(function () use ($pharmacie, $chemin): ?string {
                $verrouillee = Pharmacie::query()->whereKey($pharmacie->id)->lockForUpdate()->firstOrFail();
                $ancienne = $verrouillee->photo_facade;
                $verrouillee->update(['photo_facade' => $chemin]);

                return $ancienne;
            });
        } catch (Throwable $e) {
            // La base n'a pas suivi : pas de fichier orphelin.
            $this->fichiers->supprimer($chemin);

            throw $e;
        }

        if ($ancienne !== null && $ancienne !== $chemin) {
            $this->fichiers->supprimer($ancienne);
        }
        Log::info('Photo de façade posée depuis le back-office', [
            'pharmacie' => $pharmacie->id_public, 'compte_id' => $par->idInterne(),
            'largeur' => $image->largeur, 'hauteur' => $image->hauteur, 'metadonnees_supprimees' => $image->metadonneesSupprimees,
        ]);

        return $pharmacie->refresh();
    }

    public function retirer(Pharmacie $pharmacie, CompteAvecRole $par): Pharmacie
    {
        $ancienne = DB::transaction(function () use ($pharmacie): ?string {
            $verrouillee = Pharmacie::query()->whereKey($pharmacie->id)->lockForUpdate()->firstOrFail();
            $ancienne = $verrouillee->photo_facade;
            $verrouillee->update(['photo_facade' => null]);

            return $ancienne;
        });

        if ($ancienne !== null) {
            $this->fichiers->supprimer($ancienne);
            Log::info('Photo de façade retirée depuis le back-office', ['pharmacie' => $pharmacie->id_public, 'compte_id' => $par->idInterne()]);
        }

        return $pharmacie->refresh();
    }
}
