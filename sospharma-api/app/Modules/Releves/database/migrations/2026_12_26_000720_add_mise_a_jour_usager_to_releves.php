<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Mise à jour d'une fiche par un usager (décision 77) : de quoi juger la photo, et ce que l'équipe n'a pas retenu. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('releves', function (Blueprint $table): void {
            $table->boolean('position_simulee')->nullable()->after('ajustement_m')->comment('Position simulée annoncée par Android (mocked)');
            $table->unsignedInteger('ecart_fiche_m')->nullable()->after('position_simulee')->comment('Écart avec la position de la fiche, figé à la réception');
            $table->json('champs_ecartes')->nullable()->after('corrections')->comment('Champs non retenus par l\'équipe à la validation');
        });
    }

    public function down(): void
    {
        Schema::table('releves', function (Blueprint $table): void {
            $table->dropColumn(['position_simulee', 'ecart_fiche_m', 'champs_ecartes']);
        });
    }
};
