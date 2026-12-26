import { DatePipe } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ArrowLeft, LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, messageErreur } from '../../noyau/api.service';
import {
  CHAMPS_RELEVE,
  JOURS,
  ORIGINES_RELEVE,
  PHOTOS_RELEVE,
  STATUTS_RELEVE,
  TYPES_RELEVE,
  classeStatutReleve,
  libelle,
  telephoneLisible,
} from '../../noyau/libelles';
import { ChampsReleve, Pays, Plage, Reference, ReleveDetail } from '../../noyau/types';
import { EtatChargement } from '../../ui/chargement';

const CORRIGEABLES = ['nom', 'adresse', 'quartier', 'telephone', 'whatsapp'] as const;
type Corrigeable = (typeof CORRIGEABLES)[number];
type Corrections = Partial<Record<Corrigeable, string | null>>;

/** « 07 07 12 34 56 » → « +2250707123456 » ; un numéro déjà international garde son indicatif. */
function numeroInternational(saisi: string): string {
  const compact = saisi.replace(/[\s.()-]/g, '');
  return /^\d{10}$/.test(compact) ? `+225${compact}` : compact;
}

/** Un relevé : photos, comparaison avec la fiche, doublons proches, puis valider, renvoyer ou rejeter. */
@Component({
  selector: 'app-fiche-releve',
  imports: [FormsModule, RouterLink, DatePipe, LucideAngularModule, EtatChargement],
  template: `
    <a
      routerLink="/releves"
      class="inline-flex items-center gap-1 text-sm text-marque hover:underline"
    >
      <lucide-icon [img]="ArrowLeft" [size]="14" /> Relevés
    </a>

    @if (releve(); as r) {
      <div class="mt-2 flex flex-wrap items-center gap-3">
        <h1>{{ r.champs.nom || r.pharmacie?.nom || 'Relevé sans nom' }}</h1>
        <span [class]="classe(r.statut)">{{ texte(statuts, r.statut) }}</span>
      </div>
      <p class="mt-1 text-sm text-texte-2">
        {{ texte(types, r.type) }} · {{ r.ville?.nom }} ·
        {{ r.agent?.nom ?? texte(origines, r.origine) }} · relevé le
        {{ r.releve_le | date: 'd MMM y à HH:mm' }}
      </p>
      @if (r.appareil; as a) {
        <p class="mt-1 text-sm text-texte-2">
          Propositions déjà traitées de ce téléphone : {{ a.acceptees }} acceptées,
          {{ a.refusees }} refusées.
        </p>
      }
      @if (r.pharmacie; as p) {
        <p class="mt-1 text-sm">
          Fiche concernée :
          <a [routerLink]="['/pharmacies', p.id]" class="text-marque-fonce hover:underline">{{
            p.nom
          }}</a>
          @if (!p.actif) {
            <span class="pastille-ocre ml-1">Désactivée</span>
            <span class="text-texte-2"> Valider ne la réactive pas.</span>
          }
        </p>
      }
      @if (r.traite_le) {
        <p class="mt-1 text-sm text-texte-2">
          Traité{{ r.traite_par ? ' par ' + r.traite_par.nom : '' }} le
          {{ r.traite_le | date: 'd MMM y à HH:mm' }}
          @if (r.commentaire) {
            : « {{ r.commentaire }} »
          }
        </p>
      }
      @if (message()) {
        <p class="succes mt-4" role="status">{{ message() }}</p>
      }

      <section class="carte mt-5" aria-labelledby="titre-photos">
        <h2 id="titre-photos">Photos</h2>
        <div class="mt-3 flex flex-wrap gap-4">
          @for (p of r.photos; track p.id) {
            <figure class="w-72 max-w-full">
              @if (photos()[p.id]; as url) {
                <a [href]="url" target="_blank" rel="noopener">
                  <img
                    [src]="url"
                    [alt]="texte(typesPhoto, p.type) + ', ouvrir en grand'"
                    class="aspect-[4/3] w-full rounded-lg bg-surface object-cover"
                  />
                </a>
              } @else {
                <div
                  class="flex aspect-[4/3] items-center justify-center rounded-lg bg-surface text-sm text-texte-2"
                >
                  {{ photosEnEchec().has(p.id) ? 'Photo illisible' : 'Chargement…' }}
                </div>
              }
              <figcaption class="mt-1 text-xs text-texte-2">
                {{ texte(typesPhoto, p.type) }}
              </figcaption>
            </figure>
          } @empty {
            <p class="text-sm text-texte-2">Aucune photo reçue.</p>
          }
        </div>
      </section>

      <section class="carte mt-4" aria-labelledby="titre-infos">
        <h2 id="titre-infos">Informations relevées</h2>
        <div class="mt-3 overflow-x-auto">
          <table class="tableau">
            <thead>
              <tr>
                <th scope="col">Champ</th>
                @if (r.type === 'mise_a_jour') {
                  <th scope="col">Fiche avant</th>
                }
                <th scope="col">Relevé</th>
              </tr>
            </thead>
            <tbody>
              @for (c of r.comparaison; track c.champ) {
                <tr>
                  <td class="whitespace-nowrap text-texte-2">{{ texte(champs, c.champ) }}</td>
                  @if (r.type === 'mise_a_jour') {
                    <td class="whitespace-pre-line">{{ valeur(c.champ, c.avant) }}</td>
                  }
                  <td
                    class="whitespace-pre-line"
                    [class.font-medium]="r.type === 'mise_a_jour' && c.modifie"
                    [class.text-marque-fonce]="r.type === 'mise_a_jour' && c.modifie"
                  >
                    {{ valeur(c.champ, c.apres) }}
                    @if (c.champ === 'position') {
                      <span class="font-normal text-texte-2">
                        (à {{ r.precision_m }} m près{{
                          c.ecart_m !== undefined
                            ? ', à ' + arrondi(c.ecart_m) + ' m de la fiche'
                            : ''
                        }})
                      </span>
                      <a
                        [href]="
                          'https://www.google.com/maps?q=' + r.position.lat + ',' + r.position.lng
                        "
                        target="_blank"
                        rel="noopener noreferrer"
                        class="font-normal text-marque hover:underline"
                        >Voir sur la carte</a
                      >
                    }
                  </td>
                </tr>
              }
              @if (r.champs.assurances_proposees?.length) {
                <tr>
                  <td class="text-texte-2">Assurances à ajouter au référentiel</td>
                  @if (r.type === 'mise_a_jour') {
                    <td>—</td>
                  }
                  <td>{{ r.champs.assurances_proposees!.join(', ') }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>

      @if (r.doublons.length) {
        <section class="carte mt-4" aria-labelledby="titre-doublons">
          <h2 id="titre-doublons">Pharmacies déjà connues à moins de 100 m</h2>
          <p class="mt-1 text-sm text-texte-2">
            Si le relevé parle de l’une d’elles, choisissez-la plus bas pour ne pas créer de
            doublon.
          </p>
          <ul class="mt-3 divide-y divide-surface-2 text-sm">
            @for (d of r.doublons; track d.id) {
              <li class="py-2">
                <a
                  [routerLink]="['/pharmacies', d.id]"
                  target="_blank"
                  class="font-medium text-marque-fonce hover:underline"
                  >{{ d.nom }}</a
                >
                <span class="tabular-nums text-texte-2">
                  · {{ d.distance_m }} m
                  @if (d.telephone) {
                    · {{ telephoneLisible(d.telephone) }}
                  }
                </span>
                @if (!d.actif) {
                  <span class="pastille-ocre ml-1">Désactivée</span>
                }
                @if (d.ecarte_par_usager) {
                  <span class="text-texte-2"> · l’usager a répondu « c’est une autre »</span>
                }
              </li>
            }
          </ul>
        </section>
      }

      @if (r.statut === 'envoye') {
        <form class="carte mt-4 space-y-4" (ngSubmit)="valider()">
          <h2>Valider</h2>
          @if (r.doublons.length) {
            <div>
              <label class="etiquette" for="cible">Que faire de ce relevé ?</label>
              <select id="cible" name="cible" class="champ max-w-xl" [(ngModel)]="cible">
                <option value="">
                  {{
                    r.type === 'creation'
                      ? 'Créer une nouvelle pharmacie'
                      : 'Mettre à jour « ' + (r.pharmacie?.nom ?? 'la fiche') + ' »'
                  }}
                </option>
                @for (d of r.doublons; track d.id) {
                  <option [value]="d.id">
                    Mettre à jour « {{ d.nom }} » ({{ d.distance_m }} m{{
                      d.actif ? '' : ', désactivée'
                    }})
                  </option>
                }
              </select>
            </div>
          }
          <div class="grid gap-4 sm:grid-cols-2">
            @for (c of corrigeables; track c) {
              <div>
                <label class="etiquette" [for]="'champ-' + c">{{ texte(champs, c) }}</label>
                <input
                  [id]="'champ-' + c"
                  [name]="c"
                  class="champ"
                  [type]="c === 'telephone' || c === 'whatsapp' ? 'tel' : 'text'"
                  [(ngModel)]="saisie[c]"
                />
              </div>
            }
          </div>
          <p class="text-xs text-texte-2">
            Corrigez si besoin.
            {{
              creation()
                ? 'Le nom et l’adresse sont obligatoires.'
                : 'Un champ vide ne change pas la fiche.'
            }}
            La photo de façade devient publique et la position est marquée vérifiée sur place.
          </p>
          @if (!aUneFacade()) {
            <p class="text-sm text-ocre">
              Sans photo de façade, ce relevé ne peut pas être validé.
            </p>
          }
          @if (erreurValidation()) {
            <p class="erreur" role="alert">{{ erreurValidation() }}</p>
          }
          <button type="submit" class="bouton-principal" [disabled]="envoi() || !aUneFacade()">
            {{
              envoi()
                ? 'Envoi…'
                : creation()
                  ? 'Valider et créer la fiche'
                  : 'Valider et mettre à jour'
            }}
          </button>
        </form>
      }

      @if (r.statut === 'envoye' || r.statut === 'a_corriger') {
        <section class="carte mt-4" aria-labelledby="titre-refus">
          <h2 id="titre-refus">
            {{ peutRenvoyer() ? 'Renvoyer à l’agent ou rejeter' : 'Rejeter' }}
          </h2>
          <label class="etiquette mt-3" for="raison">
            {{
              r.origine === 'agent' ? 'Explication, lue par l’agent' : 'Raison, lue par l’usager'
            }}
          </label>
          <textarea
            id="raison"
            name="raison"
            rows="2"
            maxlength="1000"
            class="champ"
            [(ngModel)]="raison"
          ></textarea>
          @if (erreurRefus()) {
            <p class="erreur mt-3" role="alert">{{ erreurRefus() }}</p>
          }
          <div class="mt-3 flex flex-wrap gap-2">
            @if (peutRenvoyer()) {
              <button
                type="button"
                class="bouton-secondaire"
                [disabled]="envoi() || !raison.trim()"
                (click)="refuser('a-corriger')"
              >
                Demander une correction
              </button>
            }
            <button
              type="button"
              class="bouton-secondaire"
              [disabled]="envoi() || !raison.trim()"
              (click)="refuser('rejeter')"
            >
              Rejeter le relevé
            </button>
          </div>
        </section>
      }
    }
    <app-etat [charge]="charge()" [erreur]="erreur()" />
  `,
})
export class FicheReleve implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private detruit = false;

  readonly id = input.required<string>();

  protected readonly releve = signal<ReleveDetail | null>(null);
  protected readonly charge = signal(true);
  protected readonly erreur = signal<string | null>(null);
  protected readonly envoi = signal(false);
  protected readonly message = signal<string | null>(null);
  protected readonly erreurValidation = signal<string | null>(null);
  protected readonly erreurRefus = signal<string | null>(null);
  /** Photos privées, lues avec le jeton : identifiant → adresse locale. */
  protected readonly photos = signal<Record<string, string>>({});
  protected readonly photosEnEchec = signal<ReadonlySet<string>>(new Set());
  /** Identifiant → nom : le relevé ne porte que l'identifiant des assurances. */
  private readonly assurances = signal<Record<string, string>>({});

  protected saisie: Record<Corrigeable, string> = this.saisieDepuis({});
  /** Fiche existante à mettre à jour à la place (doublon) ; vide : selon le type du relevé. */
  protected readonly cibleChoisie = signal('');
  protected raison = '';

  protected readonly creation = computed(
    () => this.releve()?.type === 'creation' && !this.cibleChoisie(),
  );
  protected readonly aUneFacade = computed(
    () => this.releve()?.photos.some((p) => p.type === 'facade') ?? false,
  );
  /** Un usager n'a pas d'écran pour corriger : l'API refuse le renvoi. */
  protected readonly peutRenvoyer = computed(
    () => this.releve()?.origine === 'agent' && this.releve()?.statut === 'envoye',
  );

  protected readonly ArrowLeft = ArrowLeft;
  protected readonly corrigeables = CORRIGEABLES;
  protected readonly statuts = STATUTS_RELEVE;
  protected readonly types = TYPES_RELEVE;
  protected readonly origines = ORIGINES_RELEVE;
  protected readonly typesPhoto = PHOTOS_RELEVE;
  protected readonly champs = CHAMPS_RELEVE;
  protected readonly texte = libelle;
  protected readonly classe = classeStatutReleve;
  protected readonly telephoneLisible = telephoneLisible;
  protected readonly arrondi = Math.round;

  protected get cible(): string {
    return this.cibleChoisie();
  }

  protected set cible(id: string) {
    this.cibleChoisie.set(id);
  }

  ngOnInit(): void {
    void this.charger();
  }

  ngOnDestroy(): void {
    this.detruit = true;
    Object.values(this.photos()).forEach((url) => URL.revokeObjectURL(url));
  }

  private async charger(): Promise<void> {
    this.charge.set(true);
    this.erreur.set(null);
    try {
      const r = await firstValueFrom(this.api.get<ReleveDetail>(`admin/releves/${this.id()}`));
      this.releve.set(r);
      this.saisie = this.saisieDepuis(r.champs);
      for (const p of r.photos) void this.chargerPhoto(p.id);
      if (r.comparaison.some((c) => c.champ === 'assurances')) void this.chargerAssurances();
    } catch (e) {
      this.erreur.set(messageErreur(e));
    } finally {
      this.charge.set(false);
    }
  }

  private async chargerPhoto(id: string): Promise<void> {
    if (this.photos()[id]) return;
    try {
      const blob = await firstValueFrom(
        this.api.fichier(`admin/releves/${this.id()}/photos/${id}`),
      );
      if (this.detruit) return;
      this.photos.update((p) => ({ ...p, [id]: URL.createObjectURL(blob) }));
    } catch {
      this.photosEnEchec.update((avant) => new Set(avant).add(id));
    }
  }

  /** Confort d'affichage : sans réponse, l'identifiant reste affiché. */
  private async chargerAssurances(): Promise<void> {
    try {
      const pays = await firstValueFrom(this.api.get<Pays[]>('pays'));
      const listes = await Promise.all(
        pays.map((p) => firstValueFrom(this.api.get<Reference[]>(`pays/${p.code}/assurances`))),
      );
      this.assurances.set(Object.fromEntries(listes.flat().map((a) => [a.id, a.nom])));
    } catch {
      /* l'identifiant suffit pour traiter le relevé */
    }
  }

  private saisieDepuis(champs: ChampsReleve): Record<Corrigeable, string> {
    return {
      nom: champs.nom ?? '',
      adresse: champs.adresse ?? '',
      quartier: champs.quartier ?? '',
      telephone: champs.telephone ? telephoneLisible(champs.telephone) : '',
      whatsapp: champs.whatsapp ? telephoneLisible(champs.whatsapp) : '',
    };
  }

  /**
   * Seulement ce que l'équipe a changé. Sur une fiche existante, vider un champ du relevé effacerait
   * la valeur de la fiche (`null`) : on le refuse plutôt que de perdre un numéro sans le dire.
   */
  private corrections(champs: ChampsReleve): Corrections {
    const liste: Corrections = {};
    for (const c of CORRIGEABLES) {
      const saisi = this.saisie[c].trim();
      const nouveau =
        saisi !== '' && (c === 'telephone' || c === 'whatsapp')
          ? numeroInternational(saisi)
          : saisi;
      if (nouveau === (champs[c] ?? '')) continue;
      if (nouveau === '' && (!this.creation() || c === 'nom' || c === 'adresse')) {
        throw new Error(`${CHAMPS_RELEVE[c]} : ne videz pas ce champ, corrigez-le.`);
      }
      liste[c] = nouveau === '' ? null : nouveau;
    }
    return liste;
  }

  protected async valider(): Promise<void> {
    const r = this.releve();
    if (!r || this.envoi()) return;
    this.erreurValidation.set(null);

    if (this.creation() && (!this.saisie.nom.trim() || !this.saisie.adresse.trim())) {
      this.erreurValidation.set('Renseignez le nom et l’adresse pour créer la pharmacie.');
      return;
    }
    let corrections: Corrections;
    try {
      corrections = this.corrections(r.champs);
    } catch (e) {
      this.erreurValidation.set((e as Error).message);
      return;
    }

    const doublon = r.doublons.find((d) => d.id === this.cibleChoisie());
    const question = this.creation()
      ? `Créer « ${this.saisie.nom.trim()} » ? La fiche sera visible dans l’app tout de suite.`
      : `Mettre à jour « ${doublon?.nom ?? r.pharmacie?.nom ?? 'la fiche'} » ? Les informations, la position et la photo du relevé remplacent celles de la fiche.`;
    if (!confirm(question)) return;

    const corps: Record<string, unknown> = {};
    if (Object.keys(corrections).length) corps['corrections'] = corrections;
    if (doublon) corps['fusionner_avec'] = doublon.id;
    await this.traiter('valider', corps, 'Relevé validé.', this.erreurValidation);
  }

  protected async refuser(action: 'a-corriger' | 'rejeter'): Promise<void> {
    const raison = this.raison.trim();
    if (!raison || this.envoi()) return;
    if (action === 'rejeter' && !confirm('Rejeter ce relevé ? Il ne pourra plus être validé.'))
      return;
    await this.traiter(
      action,
      { commentaire: raison },
      action === 'rejeter' ? 'Relevé rejeté.' : 'Correction demandée à l’agent.',
      this.erreurRefus,
    );
  }

  private async traiter(
    action: string,
    corps: Record<string, unknown>,
    succes: string,
    erreur: { set(m: string | null): void },
  ): Promise<void> {
    this.envoi.set(true);
    erreur.set(null);
    this.message.set(null);
    try {
      await firstValueFrom(this.api.post(`admin/releves/${this.id()}/${action}`, corps));
      this.message.set(succes);
      this.raison = '';
      this.cibleChoisie.set('');
      // Relu en entier : la réponse n'a ni la fiche créée ni la comparaison.
      await this.charger();
    } catch (e) {
      erreur.set(messageErreur(e));
    } finally {
      this.envoi.set(false);
    }
  }

  /** Valeur d'un champ, telle qu'on la lirait sur la fiche. */
  protected valeur(champ: string, v: unknown): string {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0))
      return '—';
    switch (champ) {
      case 'telephone':
      case 'whatsapp':
        return telephoneLisible(String(v));
      case 'h24':
        return v ? 'Oui' : 'Non';
      case 'position': {
        const p = v as { lat: number; lng: number };
        return `${p.lat}, ${p.lng}`;
      }
      case 'horaires':
        return (v as Plage[])
          .map((h) => `${JOURS[h.jour]} : ${h.ouverture} à ${h.fermeture}`)
          .join('\n');
      case 'assurances':
        return (v as { id: string; tiers_payant?: boolean }[])
          .map((a) => (this.assurances()[a.id] ?? a.id) + (a.tiers_payant ? ' (tiers payant)' : ''))
          .join(', ');
      default:
        return Array.isArray(v) ? v.join(', ') : String(v);
    }
  }
}
