<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Pharmacien titulaire, tel que l'écrit la liste de l'Ordre (« M. KOUASSI Jean ») : back-office seulement. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pharmacies', function (Blueprint $table): void {
            $table->string('pharmacien', 120)->nullable()->after('nom');
        });
    }

    public function down(): void
    {
        Schema::table('pharmacies', function (Blueprint $table): void {
            $table->dropColumn('pharmacien');
        });
    }
};
