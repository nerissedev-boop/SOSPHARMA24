<?php

declare(strict_types=1);

use Illuminate\Support\Facades\Schedule;

/*
| Planification : une seule tâche cron sur o2switch lance `php artisan schedule:run` chaque minute,
| Laravel décide ensuite quoi exécuter.
*/

// Notification « nouveau tour de garde » : le samedi matin. Chaque envoi est programmé à 08:00 heure
// locale de sa ville ; passer toutes les 15 minutes couvre les fuseaux et les nouveaux essais après une panne d'Expo.
Schedule::command('notifications:garde-samedi')
    ->saturdays()
    ->everyFifteenMinutes()
    ->between('05:00', '13:00')
    ->withoutOverlapping()
    ->onOneServer();

// Sauvegarde quotidienne de la base (à copier ensuite hors du serveur).
Schedule::command('sauvegarde:base')->dailyAt('02:30')->withoutOverlapping();

// Ménage : jetons Sanctum expirés.
Schedule::command('sanctum:prune-expired --hours=24')->daily();

// Ménage : jours d'utilisation des appareils de plus de 400 jours (statistiques d'utilisateurs).
Schedule::command('notifications:purger-activite')->dailyAt('03:15')->withoutOverlapping();

// Ménage : signalements et messages au support de plus de 12 mois (page Confidentialité de l'app).
Schedule::command('donnees:effacer-envois-anciens')->dailyAt('03:30')->withoutOverlapping();

// Ménage : photo d'origine et position des envois d'usagers, 12 mois après la décision de l'équipe (même page).
Schedule::command('releves:effacer-donnees-usagers')->dailyAt('03:45')->withoutOverlapping();
