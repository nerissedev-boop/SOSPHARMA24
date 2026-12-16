<?php

declare(strict_types=1);

namespace App\Modules\Territoire\Exceptions;

use App\Commun\Erreurs\CodeErreur;
use App\Commun\Erreurs\ExceptionMetier;

/** Ouvrir une ville sans pharmacie active montrerait une liste vide dans l'app. */
final class OuvertureVilleImpossible extends ExceptionMetier
{
    public function __construct(string $nomVille)
    {
        $message = "Impossible d’ouvrir {$nomVille}\u{00A0}: aucune pharmacie active.";
        parent::__construct($message, ['statut' => [$message]]);
    }

    public function codeErreur(): CodeErreur
    {
        return CodeErreur::ValidationFailed;
    }
}
