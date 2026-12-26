<?php

declare(strict_types=1);

namespace App\Modules\Pharmacies\Models;

use App\Commun\Fichiers\PhotosFacadesPubliques;
use App\Commun\Modeles\AIdentifiantPublic;
use App\Modules\Comptes\Models\User;
use App\Modules\Territoire\Models\Ville;
use App\Modules\Territoire\Models\Zone;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;

/**
 * @property int $id
 * @property string $id_public
 * @property string|null $osm_id
 * @property int $ville_id
 * @property int|null $zone_id
 * @property string $nom
 * @property string|null $pharmacien
 * @property string $adresse
 * @property string|null $quartier
 * @property string|null $telephone numéro principal, recopié de telephones_pharmacie (écrire par TelephonesPharmacie)
 * @property string|null $whatsapp premier numéro WhatsApp, recopié de telephones_pharmacie
 * @property string|null $latitude null : position à confirmer (pharmacie de garde absente d'OpenStreetMap)
 * @property string|null $longitude
 * @property Carbon|null $position_confirmee_le position mesurée sur place ; null : approximative (OSM, import, saisie)
 * @property bool $h24
 * @property list<string>|null $services
 * @property string|null $photo_facade
 * @property Carbon|null $verifiee_le
 * @property bool $actif
 * @property-read Ville $ville
 * @property-read Zone|null $zone
 * @property-read Collection<int, Horaire> $horaires
 * @property-read Collection<int, Assurance> $assurances
 * @property-read Collection<int, Assurance> $assurancesActives
 * @property-read Collection<int, TelephonePharmacie> $telephones
 */
class Pharmacie extends Model
{
    use AIdentifiantPublic;

    protected const PREFIXE_ID = 'ph';

    protected $table = 'pharmacies';

    protected $fillable = [
        'id_public', 'osm_id', 'ville_id', 'zone_id', 'nom', 'pharmacien', 'adresse', 'quartier', 'telephone', 'whatsapp',
        'latitude', 'longitude', 'position_confirmee_le', 'h24', 'services', 'photo_facade', 'verifiee_le', 'actif',
    ];

    protected function casts(): array
    {
        return [
            'latitude' => 'decimal:6',
            'longitude' => 'decimal:6',
            'position_confirmee_le' => 'datetime',
            'h24' => 'boolean',
            'services' => 'array',
            'verifiee_le' => 'datetime',
            'actif' => 'boolean',
        ];
    }

    protected static function booted(): void
    {
        // Des coordonnées qui changent sans confirmation explicite (import OSM ou CSV, saisie sans la case)
        // ne sont plus celles mesurées sur place : la distance redevient approximative.
        static::saving(function (Pharmacie $pharmacie): void {
            if ($pharmacie->isDirty(['latitude', 'longitude']) && ! $pharmacie->isDirty('position_confirmee_le')) {
                $pharmacie->position_confirmee_le = null;
            }
        });
    }

    /** @return BelongsTo<Ville, $this> */
    public function ville(): BelongsTo
    {
        return $this->belongsTo(Ville::class);
    }

    /** @return BelongsTo<Zone, $this> */
    public function zone(): BelongsTo
    {
        return $this->belongsTo(Zone::class);
    }

    /**
     * Tous les numéros, le principal en premier.
     *
     * @return HasMany<TelephonePharmacie, $this>
     */
    public function telephones(): HasMany
    {
        return $this->hasMany(TelephonePharmacie::class)->orderBy('rang');
    }

    /** @return HasMany<Horaire, $this> */
    public function horaires(): HasMany
    {
        return $this->hasMany(Horaire::class)->orderBy('jour')->orderBy('ouverture');
    }

    /**
     * Assurances acceptées (table pharmacie_assurances), avec tiers payant, remarque et date de vérification.
     *
     * @return BelongsToMany<Assurance, $this>
     */
    public function assurances(): BelongsToMany
    {
        return $this->belongsToMany(Assurance::class, 'pharmacie_assurances')
            ->using(PharmacieAssurance::class)
            ->withPivot(['tiers_payant', 'remarque', 'verifiee_le'])
            ->withTimestamps();
    }

    /**
     * Assurances acceptées encore actives dans le référentiel : ce que voient l'app et les filtres.
     *
     * @return BelongsToMany<Assurance, $this>
     */
    public function assurancesActives(): BelongsToMany
    {
        return $this->assurances()->where('assurances.actif', true);
    }

    /** @return BelongsToMany<User, $this> */
    public function membres(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'membres_pharmacie')->withTimestamps();
    }

    /**
     * @param  Builder<Pharmacie>  $requete
     * @return Builder<Pharmacie>
     */
    public function scopeActives(Builder $requete): Builder
    {
        return $requete->where('pharmacies.actif', true);
    }

    /** URL publique de la photo de façade (relevé terrain validé), ou null. */
    public function urlPhotoFacade(): ?string
    {
        return $this->photo_facade !== null ? Storage::disk('public')->url($this->photo_facade) : null;
    }

    /** Petite image (320 px) pour les listes ; null pour une photo d'avant la décision 76. */
    public function urlPhotoVignette(): ?string
    {
        $chemin = $this->photo_facade !== null ? PhotosFacadesPubliques::vignette($this->photo_facade) : null;

        return $chemin !== null ? Storage::disk('public')->url($chemin) : null;
    }

    /** Faux tant que la position n'a pas été relevée : ni distance, ni carte, ni itinéraire. */
    public function aUnePosition(): bool
    {
        return $this->latitude !== null && $this->longitude !== null;
    }

    /** Position mesurée sur place : l'app affiche « 1,2 km » et non « ≈ 1,2 km ». */
    public function positionConfirmee(): bool
    {
        return $this->aUnePosition() && $this->position_confirmee_le !== null;
    }

    public function lat(): ?float
    {
        return $this->latitude !== null ? (float) $this->latitude : null;
    }

    public function lng(): ?float
    {
        return $this->longitude !== null ? (float) $this->longitude : null;
    }
}
