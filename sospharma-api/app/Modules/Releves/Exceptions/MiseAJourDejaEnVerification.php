<?php

declare(strict_types=1);

namespace App\Modules\Releves\Exceptions;

use App\Commun\Erreurs\CodeErreur;
use App\Commun\Erreurs\ExceptionMetier;

/** L'appareil a déjà une mise à jour de cette fiche, façade reçue, que l'équipe n'a pas encore traitée. */
final class MiseAJourDejaEnVerification extends ExceptionMetier
{
    public function __construct(string $message = 'Votre mise à jour de cette fiche est déjà en vérification.')
    {
        parent::__construct($message);
    }

    public function codeErreur(): CodeErreur
    {
        return CodeErreur::Conflict;
    }
}
