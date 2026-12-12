<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Une ligne par appareil et par jour d'utilisation : « ce téléphone a ouvert l'app ce jour-là », rien d'autre.
 * Sert à compter les actifs (statistiques du back-office) ; purgée au-delà de 400 jours.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('activite_appareils', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('appareil_id')->constrained('appareils')->cascadeOnDelete();
            $table->date('jour')->comment('Jour UTC (= heure d\'Abidjan)');

            $table->unique(['appareil_id', 'jour']);
            // Comptes par période : la plage de jours, puis les appareils distincts sans relire la table.
            $table->index(['jour', 'appareil_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('activite_appareils');
    }
};
