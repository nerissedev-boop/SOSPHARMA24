import { DatePipe } from '@angular/common';
import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ArrowLeft, LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, messageErreur } from '../../noyau/api.service';
import {
  ALERTES_RELEVE,
  CHAMPS_RELEVE,
  JOURS,
  ORIGINES_RELEVE,
  PHOTOS_RELEVE,
  STATUTS_RELEVE,
  TYPES_RELEVE,
  classeStatutReleve,
  distanceLisible,
  libelle,
  telephoneLisible,
} from '../../noyau/libelles';
import { ChampsReleve, Pays, Pharmacie, Plage, Reference, ReleveDetail } from '../../noyau/types';
import { EtatChargement } from '../../ui/chargement';

const CORRIGEABLES = ['nom', 'adresse', 'quartier', 'telephone', 'whatsapp'] as const;
type Corrigeable = (typeof CORRIGEABLES)[number];
type Corrections = Partial<Record<Corrigeable, string | null>>;

/** Ce qu'on peut laisser de côté en validant une mise à jour (`ecarter` de l'API), avec son article. */
const REPRIS: Record<string, string> = {
  facade: 'la façade',
  position: 'la position',
  nom: 'le nom',
  adresse: 'l’adresse',
  quartier: 'le quartier',
  telephone: 'le téléphone',
  whatsapp: 'le numéro WhatsApp',
  h24: 'l’ouverture 24h/24',
  services: 'les services',
  horaires: 'les horaires',
  assurances: 'les assurances',
};

/** Au-delà, la position approximative de la fiche et la photo peuvent désigner deux lieux différents. */
const ECART_SANS_DOUTE_M = 100;

const DU_LUNDI_AU_DIMANCHE = [1, 2, 3, 4, 5, 6, 0];

function vide(v: unknown): boolean {
  return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
}

function enumerer(champs: string[]): string {
  return new Intl.ListFormat('fr').format(champs.map((c) => REPRIS[c] ?? c));
}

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
        <h1>{{ r.champs.nom || r.pharmacie_nom || r.pharmacie?.nom || 'Relevé sans nom' }}</h1>
        <span [class]="classe(r.statut)">{{ texte(statuts, r.statut) }}</span>
      </div>
      <p class="mt-1 text-sm text-texte-2">
        {{ texte(types, r.type) }} · {{ r.ville?.nom }} · {{ texte(origines, r.origine)
        }}{{ r.agent ? ' (' + r.agent.nom + ')' : '' }} · relevé le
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
          @if (r.champs_ecartes?.length) {
            <br />Non repris sur la fiche : {{ enumerer(r.champs_ecartes!) }}.
          }
        </p>
      }
      @if (r.alertes?.length) {
        <ul
          class="mt-4 space-y-1 rounded-lg bg-ocre-clair px-3 py-2 text-sm text-ocre"
          aria-label="Points à vérifier"
        >
          @for (a of r.alertes; track a) {
            <li>
              @if (a === 'autres_en_attente') {
                Autres envois à traiter sur cette fiche :
                @for (autre of r.autres_en_attente; track autre.id; let dernier = $last) {
                  <a [routerLink]="['/releves', autre.id]" target="_blank" class="underline"
                    >{{ texte(origines, autre.origine) }}, le
                    {{ autre.releve_le | date: 'd MMM y à HH:mm' }}</a
                  >{{ dernier ? '.' : ' · ' }}
                }
              } @else {
                {{ alerte(a, r) }}
              }
            </li>
          }
        </ul>
      }
      @if (message()) {
        <p class="succes mt-4" role="status">{{ message() }}</p>
      }

      <section class="carte mt-5" aria-labelledby="titre-photos">
        <h2 id="titre-photos">Photos</h2>
        <div class="mt-3 flex flex-wrap gap-4">
          @if (ficheVisee(); as f) {
            <figure class="w-72 max-w-full">
              @if (f.photo_facade; as url) {
                <a [href]="url" target="_blank" rel="noopener">
                  <img
                    [src]="url"
                    alt="Façade actuelle, ouvrir en grand"
                    class="aspect-[4/3] w-full rounded-lg bg-surface object-cover"
                  />
                </a>
              } @else {
                <div
                  class="flex aspect-[4/3] items-center justify-center rounded-lg bg-surface text-sm text-texte-2"
                >
                  Pas de photo sur la fiche
                </div>
              }
              <figcaption class="mt-1 text-xs text-texte-2">Façade actuelle</figcaption>
            </figure>
          }
          @for (p of photosTriees(); track p.id) {
            <figure class="w-72 max-w-full">
              @if (photos()[p.id]; as url) {
                <a [href]="url" target="_blank" rel="noopener">
                  <img
                    [src]="url"
                    [alt]="titrePhoto(p.type) + ', ouvrir en grand'"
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
                {{ titrePhoto(p.type) }}
              </figcaption>
            </figure>
          } @empty {
            <p class="text-sm text-texte-2">
              @if (r.donnees_effacees_le) {
                Photo d’origine et position effacées le
                {{ r.donnees_effacees_le | date: 'd MMM y' }}, 12 mois après la décision.
              } @else {
                Aucune photo reçue.
              }
            </p>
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
                    <td class="whitespace-pre-line tabular-nums">{{ valeur(c.champ, c.avant) }}</td>
                  }
                  @let change =
                    r.type === 'mise_a_jour' && c.modifie && !r.champs_ecartes?.includes(c.champ);
                  <td
                    class="tabular-nums"
                    [class.font-medium]="change"
                    [class.text-marque-fonce]="change"
                  >
                    @if (c.champ === 'horaires' && change) {
                      @let avant = semaine(c.avant);
                      @for (jour of semaine(c.apres); track $index) {
                        <div
                          [class.font-normal]="jour === avant[$index]"
                          [class.text-texte]="jour === avant[$index]"
                        >
                          {{ jour }}
                        </div>
                      }
                    } @else {
                      <span class="whitespace-pre-line">{{ valeur(c.champ, c.apres) }}</span>
                    }
                    @if (r.champs_ecartes?.includes(c.champ)) {
                      <span class="text-texte-2"> (non repris)</span>
                    }
                    @if (c.champ === 'position' && r.position) {
                      <span class="font-normal text-texte-2">
                        (à {{ r.precision_m }} m près{{
                          c.ecart_m !== undefined
                            ? ', à ' + distanceLisible(c.ecart_m) + ' de la fiche'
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
          @if (choix().length) {
            <fieldset class="space-y-2 text-sm">
              <legend class="mb-2 font-medium text-texte-2">
                À reporter sur la fiche (ce qui n’est pas coché ne change pas)
              </legend>
              @if (lectureFiche()) {
                <p class="text-texte-2" role="status">Lecture de la fiche…</p>
              } @else {
                @for (c of choix(); track c) {
                  <div>
                    <label class="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        class="h-4 w-4 accent-marque"
                        [name]="'reprendre-' + c"
                        [checked]="!ecartes().has(c)"
                        [attr.aria-describedby]="
                          c === 'position' || c === 'facade' ? 'aide-' + c : null
                        "
                        (change)="basculer(c)"
                      />
                      {{ absentDeLaFiche(c) ? 'Ajouter' : 'Remplacer' }} {{ repris[c] }}
                    </label>
                    @if (c === 'facade') {
                      <p id="aide-facade" class="ml-6 text-xs text-texte-2">
                        La photo devient publique.
                      </p>
                    }
                    @if (c === 'position') {
                      <p id="aide-position" class="ml-6 text-xs text-texte-2">
                        @if (absentDeLaFiche('position')) {
                          La fiche n’a pas encore de position.
                        } @else {
                          @if (ecartPosition(); as ecart) {
                            À {{ distanceLisible(ecart) }} de la position actuelle.
                          }
                          @if (ficheActuelle(); as p) {
                            @if (p.position_confirmee_le) {
                              L’actuelle a été confirmée sur place le
                              {{ p.position_confirmee_le | date: 'd MMM y' }}.
                            } @else {
                              L’actuelle est approximative.
                            }
                          } @else if (r.origine === 'public') {
                            La fiche n’a pas pu être lue : comparez sur la carte.
                          }
                        }
                        Si vous la cochez, elle sera marquée vérifiée sur place.
                      </p>
                    }
                  </div>
                }
              }
            </fieldset>
          }
          <div class="grid gap-4 sm:grid-cols-2">
            @for (c of corrigeables(); track c) {
              <div>
                <label class="etiquette" [for]="'champ-' + c">{{ texte(champs, c) }}</label>
                <input
                  [id]="'champ-' + c"
                  [name]="c"
                  class="champ"
                  [type]="c === 'telephone' || c === 'whatsapp' ? 'tel' : 'text'"
                  [disabled]="ecartes().has(c)"
                  [(ngModel)]="saisie[c]"
                />
              </div>
            }
          </div>
          <p class="text-xs text-texte-2">
            @if (corrigeables().length) {
              Corrigez si besoin.
              @if (creation()) {
                Le nom et l’adresse sont obligatoires.
              } @else if (!miseAJourUsager()) {
                Un champ vide ne change pas la fiche.
              }
            }
            @if (!choix().length) {
              La photo de façade devient publique et la position est marquée vérifiée sur place.
            }
          </p>
          @if (!aUneFacade()) {
            <p class="text-sm text-ocre">
              Sans photo de façade, ce relevé ne peut pas être validé.
            </p>
          }
          @if (rienARetenir()) {
            <p class="text-sm text-ocre" role="status">
              Rien n’est coché : cochez au moins une information, ou
              <button type="button" class="underline" (click)="allerAuRejet()">
                écrivez la raison du rejet</button
              >.
            </p>
          }
          @if (erreurValidation()) {
            <p class="erreur" role="alert">{{ erreurValidation() }}</p>
          }
          <button
            type="submit"
            class="bouton-principal"
            [disabled]="envoi() || !aUneFacade() || lectureFiche() || rienARetenir()"
          >
            {{ envoi() ? 'Envoi…' : libelleValider() }}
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
            #champRaison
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
  private readonly champRaison = viewChild<ElementRef<HTMLTextAreaElement>>('champRaison');

  /** Champs décochés : la fiche les garde tels quels. */
  protected readonly ecartes = signal<ReadonlySet<string>>(new Set());
  protected readonly lectureFiche = signal(false);
  /** Fiche visée, lue pour un envoi d'usager : le relevé ne dit pas si sa position est confirmée. */
  protected readonly ficheActuelle = signal<Pharmacie | null>(null);

  protected readonly creation = computed(
    () => this.releve()?.type === 'creation' && !this.cibleChoisie(),
  );
  protected readonly aUneFacade = computed(
    () => this.releve()?.photos.some((p) => p.type === 'facade') ?? false,
  );
  private readonly doublonChoisi = computed(() =>
    this.releve()?.doublons.find((d) => d.id === this.cibleChoisie()),
  );
  /** La fiche que la validation modifierait ; null pour une création ou un relevé déjà traité. */
  protected readonly ficheVisee = computed(() => {
    const r = this.releve();
    if (!r || r.statut === 'valide' || r.statut === 'rejete') return null;
    return this.doublonChoisi() ?? (r.type === 'mise_a_jour' ? r.pharmacie : null);
  });
  protected readonly photosTriees = computed(() =>
    [...(this.releve()?.photos ?? [])].sort(
      (a, b) => Number(b.type === 'facade') - Number(a.type === 'facade'),
    ),
  );
  /**
   * Ce que l'équipe peut garder ou écarter. Vide pour une création, et sur une API qui ne connaît pas
   * encore `ecarter` : proposer un choix qu'elle n'appliquerait pas écraserait la fiche.
   */
  protected readonly choix = computed(() => {
    const r = this.releve();
    if (!r || this.creation() || r.champs_ecartes === undefined) return [];
    const champs = r.comparaison
      .filter((c) => c.modifie && c.champ !== 'position' && c.champ in REPRIS)
      .map((c) => c.champ);
    return [...(this.aUneFacade() ? ['facade'] : []), 'position', ...champs];
  });
  private readonly retenus = computed(() => this.choix().filter((c) => !this.ecartes().has(c)));
  protected readonly rienARetenir = computed(
    () => this.choix().length > 0 && !this.lectureFiche() && this.retenus().length === 0,
  );
  /** Distance à la fiche visée aujourd'hui (celle de l'alerte est figée à la réception). */
  protected readonly ecartPosition = computed(
    () =>
      this.doublonChoisi()?.distance_m ??
      this.releve()?.comparaison.find((c) => c.champ === 'position')?.ecart_m,
  );
  protected readonly miseAJourUsager = computed(
    () => this.releve()?.origine === 'public' && this.releve()?.type === 'mise_a_jour',
  );
  /** Mise à jour d'un usager : seulement ce qu'il propose, jamais de numéro. */
  protected readonly corrigeables = computed(() =>
    this.miseAJourUsager()
      ? CORRIGEABLES.filter(
          (c) => c !== 'telephone' && c !== 'whatsapp' && !!this.releve()?.champs[c],
        )
      : CORRIGEABLES,
  );
  /** Un usager n'a pas d'écran pour corriger : l'API refuse le renvoi. */
  protected readonly peutRenvoyer = computed(
    () => this.releve()?.origine === 'agent' && this.releve()?.statut === 'envoye',
  );

  protected readonly ArrowLeft = ArrowLeft;
  protected readonly statuts = STATUTS_RELEVE;
  protected readonly types = TYPES_RELEVE;
  protected readonly origines = ORIGINES_RELEVE;
  protected readonly champs = CHAMPS_RELEVE;
  protected readonly texte = libelle;
  protected readonly classe = classeStatutReleve;
  protected readonly telephoneLisible = telephoneLisible;
  protected readonly distanceLisible = distanceLisible;
  protected readonly repris = REPRIS;
  protected readonly enumerer = enumerer;

  protected get cible(): string {
    return this.cibleChoisie();
  }

  protected set cible(id: string) {
    this.cibleChoisie.set(id);
    void this.preparerChoix();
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
      if (r.statut === 'envoye') void this.preparerChoix();
      for (const p of r.photos) void this.chargerPhoto(p.id);
      if (r.comparaison.some((c) => c.champ === 'assurances')) void this.chargerAssurances();
    } catch (e) {
      this.erreur.set(messageErreur(e));
    } finally {
      this.charge.set(false);
    }
  }

  /**
   * Tout est repris d'un agent. D'un usager aussi, sauf la position : elle ne remplace d'office qu'une
   * position absente, ou approximative et toute proche.
   */
  private async preparerChoix(): Promise<void> {
    this.ecartes.set(new Set());
    this.ficheActuelle.set(null);
    this.lectureFiche.set(false);
    const cible = this.ficheVisee();
    if (!cible || !this.choix().length || this.releve()?.origine !== 'public') return;

    this.lectureFiche.set(true);
    let fiche: Pharmacie | null = null;
    try {
      fiche = await firstValueFrom(this.api.get<Pharmacie>(`admin/pharmacies/${cible.id}`));
    } catch {
      /* fiche illisible : la position reste décochée, à l'équipe de juger */
    }
    if (this.ficheVisee()?.id !== cible.id) return;
    this.ficheActuelle.set(fiche);
    const ecart = this.ecartPosition();
    const sansDoute =
      fiche !== null &&
      (fiche.position === null ||
        (fiche.position_confirmee_le === null &&
          ecart !== undefined &&
          ecart <= ECART_SANS_DOUTE_M));
    if (!sansDoute) this.ecartes.set(new Set(['position']));
    this.lectureFiche.set(false);
  }

  protected basculer(champ: string): void {
    this.ecartes.update((avant) => {
      const suite = new Set(avant);
      if (!suite.delete(champ)) suite.add(champ);
      return suite;
    });
  }

  protected absentDeLaFiche(champ: string): boolean {
    if (champ === 'facade') return !this.ficheVisee()?.photo_facade;
    // Doublon choisi : la comparaison de l'API ne porte pas sur cette fiche.
    if (this.doublonChoisi()) return false;
    return vide(this.releve()?.comparaison.find((c) => c.champ === champ)?.avant);
  }

  protected allerAuRejet(): void {
    this.champRaison()?.nativeElement.focus();
  }

  protected alerte(code: string, r: ReleveDetail): string {
    if (code === 'photo_loin' && r.ecart_fiche_m) {
      return `Photo prise à ${distanceLisible(r.ecart_fiche_m)} de la position connue de la fiche.`;
    }
    return ALERTES_RELEVE[code]?.phrase ?? code;
  }

  protected titrePhoto(type: string): string {
    return type === 'facade' && this.ficheVisee()
      ? 'Nouvelle façade'
      : libelle(PHOTOS_RELEVE, type);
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

  private valeurSaisie(c: Corrigeable): string {
    const saisi = this.saisie[c].trim();
    return saisi !== '' && (c === 'telephone' || c === 'whatsapp')
      ? numeroInternational(saisi)
      : saisi;
  }

  /** Les cases cochées, et ce que l'équipe a rempli elle-même sans que le relevé le propose. */
  private aReporter(): string[] {
    const ajoutes = this.corrigeables().filter((c) => {
      const saisi = this.valeurSaisie(c);
      return !this.choix().includes(c) && !!saisi && saisi !== this.releve()?.champs[c];
    });
    return [...this.retenus(), ...ajoutes];
  }

  protected libelleValider(): string {
    if (this.creation()) return 'Valider et créer la fiche';
    if (!this.choix().length || this.rienARetenir()) return 'Valider et mettre à jour';
    const champs = this.aReporter();
    return `Valider et mettre à jour ${champs.length > 3 ? champs.length + ' informations' : enumerer(champs)}`;
  }

  /**
   * Seulement ce que l'équipe a changé. Sur une fiche existante, vider un champ du relevé effacerait
   * la valeur de la fiche (`null`) : on le refuse plutôt que de perdre un numéro sans le dire.
   */
  private corrections(champs: ChampsReleve): Corrections {
    const liste: Corrections = {};
    for (const c of CORRIGEABLES) {
      if (this.ecartes().has(c)) continue;
      const nouveau = this.valeurSaisie(c);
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
    if (!r || this.envoi() || this.lectureFiche() || this.rienARetenir()) return;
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

    const doublon = this.doublonChoisi();
    const ecarter = this.choix().filter((c) => this.ecartes().has(c));
    const effet = this.choix().length
      ? `À reporter sur la fiche : ${enumerer(this.aReporter())}.` +
        (ecarter.length ? ` Sans changement : ${enumerer(ecarter)}.` : '')
      : 'Les informations, la position et la photo du relevé remplacent celles de la fiche.';
    const question = this.creation()
      ? `Créer « ${this.saisie.nom.trim()} » ? La fiche sera visible dans l’app tout de suite.`
      : `Mettre à jour « ${doublon?.nom ?? r.pharmacie?.nom ?? 'la fiche'} » ? ${effet}`;
    if (!confirm(question)) return;

    const corps: Record<string, unknown> = {};
    if (Object.keys(corrections).length) corps['corrections'] = corrections;
    if (doublon) corps['fusionner_avec'] = doublon.id;
    if (ecarter.length) corps['ecarter'] = ecarter;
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

  /** Sept lignes, du lundi au dimanche : les colonnes avant et après se lisent côte à côte. */
  protected semaine(horaires: unknown): string[] {
    if (vide(horaires)) return [];
    return DU_LUNDI_AU_DIMANCHE.map((jour) => {
      const plages = (horaires as Plage[])
        .filter((h) => h.jour === jour)
        .map((h) => `${h.ouverture} à ${h.fermeture}`)
        .sort();
      return `${JOURS[jour]} : ${plages.join(', ') || 'fermée'}`;
    });
  }

  /** Valeur d'un champ, telle qu'on la lirait sur la fiche. */
  protected valeur(champ: string, v: unknown): string {
    if (vide(v)) return '—';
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
        return this.semaine(v).join('\n');
      case 'assurances':
        return (v as { id: string; tiers_payant?: boolean }[])
          .map((a) => (this.assurances()[a.id] ?? a.id) + (a.tiers_payant ? ' (tiers payant)' : ''))
          .join(', ');
      default:
        return Array.isArray(v) ? v.join(', ') : String(v);
    }
  }
}
