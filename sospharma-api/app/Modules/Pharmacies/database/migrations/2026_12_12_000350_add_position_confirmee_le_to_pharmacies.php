<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Position mesurée sur place (relevé validé, ou attestée par l'équipe) : sans cette date, la position
 * vient d'OSM, d'un import ou d'une saisie, et l'app affiche la distance comme approximative.
 * La reprise de l'existant se fait par `pharmacies:reprendre-positions-confirmees` (module Relevés).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pharmacies', function (Blueprint $table): void {
            $table->dateTime('position_confirmee_le')->nullable()->after('longitude');
            $table->index('position_confirmee_le');
        });
    }

    public function down(): void
    {
        Schema::table('pharmacies', function (Blueprint $table): void {
            $table->dropIndex(['position_confirmee_le']);
            $table->dropColumn('position_confirmee_le');
        });
    }
};
