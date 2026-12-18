<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\RateLimiter;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\UnauthorizedHttpException;

/**
 * Accès à /docs/api : libre en local ; ailleurs, authentification HTTP Basic d'un compte admin actif
 * (l'API n'a pas de session, l'équipe se connecte avec son e-mail et son mot de passe du back-office).
 *
 * Les identifiants faux sont comptés par adresse IP, avec la même limite que la connexion du
 * back-office : sans elle, cette page permettait d'essayer des mots de passe admin sans fin.
 */
class AccesDocumentation
{
    public function handle(Request $request, Closure $next): Response
    {
        if (app()->environment('local')) {
            return $next($request);
        }

        $cle = 'documentation|'.$request->ip();
        $limite = (int) config('sospharma.limites.connexions_par_minute', 5);
        if (RateLimiter::tooManyAttempts($cle, $limite)) {
            $attente = RateLimiter::availableIn($cle);
            abort(429, "Trop d'essais. Réessayez dans {$attente} secondes.", ['Retry-After' => (string) $attente]);
        }

        try {
            // Lève une 401 avec l'en-tête WWW-Authenticate si les identifiants manquent ou sont faux.
            Auth::guard('web')->onceBasic('email', ['actif' => true]);
        } catch (UnauthorizedHttpException $exception) {
            // Le premier passage du navigateur, sans identifiants, ne compte pas comme un essai.
            if ($request->getUser() !== null) {
                RateLimiter::hit($cle, 60);
            }
            throw $exception;
        }

        abort_unless(Gate::forUser(Auth::guard('web')->user())->allows('viewApiDocs'), 403);

        return $next($request);
    }
}
