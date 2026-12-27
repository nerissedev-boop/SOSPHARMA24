<?php

declare(strict_types=1);

namespace App\Modules\Releves\Http\Requests;

use App\Commun\Http\Requetes\RequeteApi;

/**
 * POST /propositions : un usager propose une pharmacie manquante ou, avec « pharmacie », met à jour une fiche.
 * latitude/longitude = le repère (éventuellement ajusté à la main) ; gps_latitude/gps_longitude = la position
 * du téléphone à la prise de la photo de façade. Les deux doivent être à 100 m au plus l'un de l'autre.
 * Mise à jour : ni nom ni téléphone (les numéros viennent des imports et des agents) ; la façade seule suffit.
 */
class EnvoyerPropositionRequest extends RequeteApi
{
    public const PRECISION_MAX_M = 30;

    public function rules(): array
    {
        $miseAJour = $this->filled('pharmacie');

        return [
            // Identifiant généré par le téléphone (UUID) : un renvoi ne crée pas de doublon.
            'identifiant' => ['required', 'string', 'min:8', 'max:64', 'regex:/^[A-Za-z0-9\-_]+$/'],
            'latitude' => ['required', 'numeric', 'between:-90,90'],
            'longitude' => ['required', 'numeric', 'between:-180,180'],
            'gps_latitude' => ['required', 'numeric', 'between:-90,90'],
            'gps_longitude' => ['required', 'numeric', 'between:-180,180'],
            'precision_m' => ['required', 'numeric', 'min:0', 'max:'.self::PRECISION_MAX_M],
            'releve_le' => ['required', 'date'],
            // Android annonce une position simulée : signalée à l'équipe, jamais refusée.
            'position_simulee' => ['sometimes', 'nullable', 'boolean'],
            'pharmacie' => ['sometimes', 'nullable', 'string', 'regex:/^ph_[a-z0-9]+$/'],
            'nom' => $miseAJour ? ['prohibited'] : ['required', 'string', 'min:2', 'max:150'],
            // L'app ne demande plus de numéro (décision 77) ; encore accepté des anciennes versions.
            'telephone' => $miseAJour ? ['prohibited'] : ['sometimes', 'nullable', 'string', 'regex:/^\+\d{8,15}$/'],
            'adresse' => $miseAJour ? ['sometimes', 'nullable', 'string', 'min:2', 'max:255'] : ['prohibited'],
            'horaires' => $miseAJour ? ['sometimes', 'array', 'min:1', 'max:28'] : ['prohibited'],
            ...($miseAJour ? EnregistrerReleveRequest::reglesPlages('horaires') : []),
            // Pharmacies connues à 100 m que l'usager a vues et écartées (« Non, c'est une autre »).
            'doublons_ecartes' => $miseAJour ? ['prohibited'] : ['sometimes', 'array', 'max:20'],
            'doublons_ecartes.*' => ['string', 'distinct', 'regex:/^ph_[a-z0-9]+$/'],
        ];
    }

    public function messages(): array
    {
        return [
            'precision_m.max' => 'Position trop imprécise (plus de '.self::PRECISION_MAX_M.' m) : attendez quelques secondes à l\'extérieur.',
            'telephone.prohibited' => 'Le téléphone ne se modifie pas ici : notre équipe vérifie les numéros.',
            'horaires.min' => 'Indiquez au moins une plage d\'ouverture, ou n\'envoyez pas d\'horaires.',
            'telephone.regex' => 'Le téléphone doit être au format international, par exemple +2250102030405.',
        ];
    }
}
