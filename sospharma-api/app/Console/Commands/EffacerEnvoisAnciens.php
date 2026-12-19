<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Modules\Signalements\Models\Signalement;
use App\Modules\Support\Models\MessageSupport;
use App\Modules\Support\Services\MessagesSupport;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

/**
 * Promesse de la page Confidentialité de l'app (19 déc. 2026) : signalements et messages au support,
 * captures comprises, sont effacés 12 mois après leur envoi, traités ou non.
 * Deux modules sont touchés : la commande vit ici, comme donnees:retirer-test.
 */
class EffacerEnvoisAnciens extends Command
{
    public const CONSERVATION_MOIS = 12;

    protected $signature = 'donnees:effacer-envois-anciens';

    protected $description = 'Efface les signalements et les messages au support (captures comprises) envoyés il y a plus de 12 mois.';

    public function handle(): int
    {
        $limite = now()->subMonths(self::CONSERVATION_MOIS);
        $disque = Storage::disk(MessagesSupport::DISQUE);

        $messages = 0;
        MessageSupport::query()->where('created_at', '<', $limite)->chunkById(200, function ($lot) use ($disque, &$messages): void {
            foreach ($lot as $message) {
                if ($message->capture_chemin !== null) {
                    $disque->delete($message->capture_chemin);
                }
                $message->delete();
                $messages++;
            }
        });

        $signalements = Signalement::query()->where('created_at', '<', $limite)->delete();

        Log::info('Envois anciens effacés', ['messages_support' => $messages, 'signalements' => $signalements, 'conservation_mois' => self::CONSERVATION_MOIS]);
        $this->line("{$messages} message(s) au support et {$signalements} signalement(s) effacé(s).");

        return self::SUCCESS;
    }
}
