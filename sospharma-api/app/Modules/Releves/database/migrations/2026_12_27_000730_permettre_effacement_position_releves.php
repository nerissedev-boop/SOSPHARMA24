<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Effacement des envois d'usagers, 12 mois après la décision (décision 78) : la position doit pouvoir être vide. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('releves', function (Blueprint $table): void {
            $table->decimal('latitude', 9, 6)->nullable()->change();
            $table->decimal('longitude', 9, 6)->nullable()->change();
            $table->decimal('precision_m', 5, 1)->nullable()->comment('Précision GPS annoncée par le téléphone, 30 m au plus')->change();
            $table->dateTime('donnees_effacees_le')->nullable()->after('traite_le')->comment('Usager : photo d\'origine et position effacées');
        });
    }

    /** Les positions restent facultatives : celles déjà effacées ne peuvent pas revenir. */
    public function down(): void
    {
        Schema::table('releves', function (Blueprint $table): void {
            $table->dropColumn('donnees_effacees_le');
        });
    }
};
