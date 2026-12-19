<?php

declare(strict_types=1);

use App\Modules\Signalements\Enums\MotifSignalement;
use App\Modules\Signalements\Enums\StatutSignalement;
use App\Modules\Signalements\Models\Signalement;
use App\Modules\Support\Enums\StatutMessage;
use App\Modules\Support\Enums\SujetMessage;
use App\Modules\Support\Models\MessageSupport;
use App\Modules\Support\Services\MessagesSupport;
use Illuminate\Support\Facades\Storage;

it('efface signalements et messages au support de plus de 12 mois, captures comprises, et garde les récents', function (): void {
    Storage::fake(MessagesSupport::DISQUE);
    $pharmacie = creerPharmacie(creerAbidjan());

    $envoyer = function (string $quand, ?string $capture = null) use ($pharmacie): array {
        $this->travelTo(now()->parse($quand));
        $signalement = Signalement::create(['pharmacie_id' => $pharmacie->id, 'motif' => MotifSignalement::Fermee, 'statut' => StatutSignalement::Traite]);
        if ($capture !== null) {
            Storage::disk(MessagesSupport::DISQUE)->put($capture, 'image');
        }
        $message = MessageSupport::create([
            'sujet' => SujetMessage::Question,
            'message' => 'Un message de test assez long.',
            'contact' => '+2250700000000',
            'capture_chemin' => $capture,
            'statut' => StatutMessage::Nouveau,
        ]);
        $this->travelBack();

        return [$signalement, $message];
    };

    [$ancienSignalement, $ancienMessage] = $envoyer('-13 months', 'support/ancienne.jpg');
    [$recentSignalement, $recentMessage] = $envoyer('-11 months', 'support/recente.jpg');

    $this->artisan('donnees:effacer-envois-anciens')
        ->expectsOutput('1 message(s) au support et 1 signalement(s) effacé(s).')
        ->assertSuccessful();

    expect(Signalement::find($ancienSignalement->id))->toBeNull()
        ->and(MessageSupport::find($ancienMessage->id))->toBeNull()
        ->and(Signalement::find($recentSignalement->id))->not->toBeNull()
        ->and(MessageSupport::find($recentMessage->id))->not->toBeNull();
    Storage::disk(MessagesSupport::DISQUE)->assertMissing('support/ancienne.jpg');
    Storage::disk(MessagesSupport::DISQUE)->assertExists('support/recente.jpg');
});

it('est planifiée chaque nuit', function (): void {
    $this->artisan('schedule:list')->expectsOutputToContain('donnees:effacer-envois-anciens')->assertSuccessful();
});
