import { DecimalPipe, formatDate, formatNumber } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  LOCALE_ID,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LucideAngularModule, Search } from 'lucide-angular';
import { messageErreur } from '../../noyau/api.service';
import { TerritoireService } from '../../noyau/territoire.service';
import { StatutVille, VilleAdmin } from '../../noyau/types';
import { EtatChargement } from '../../ui/chargement';
import { FormulaireVille, VilleEnregistree } from './formulaire-ville';

/** Seule la Côte d'Ivoire est configurée pour l'instant. */
const PAYS = 'CI';

function pluriel(n: number, un: string, plusieurs: string): string {
  return `${n} ${n > 1 ? plusieurs : un}`;
}

/** Villes du pays : ce que l'app en montre déjà, et l'ouverture d'une ville de l'intérieur. */
@Component({
  selector: 'app-villes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    DecimalPipe,
    LucideAngularModule,
    EtatChargement,
    FormulaireVille,
  ],
  template: `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1>Villes</h1>
      <button type="button" class="bouton-principal" (click)="ajouter()">Ajouter une ville</button>
    </div>
    <p class="mt-1 text-sm text-texte-2">
      L’app ne montre les pharmacies que des villes ouvertes. Les autres y sont annoncées
      «&nbsp;bientôt&nbsp;».
    </p>

    <form class="carte mt-5 flex flex-wrap items-end gap-3" (submit)="$event.preventDefault()">
      <div>
        <label class="etiquette" for="recherche">Ville</label>
        <div class="relative">
          <span
            class="pointer-events-none absolute inset-y-0 left-3 flex items-center text-texte-2"
          >
            <lucide-icon [img]="Search" [size]="16" />
          </span>
          <input
            id="recherche"
            name="recherche"
            type="search"
            class="champ pl-9"
            placeholder="Nom de la ville"
            autocomplete="off"
            [ngModel]="recherche()"
            (ngModelChange)="recherche.set($event)"
          />
        </div>
      </div>
      <div>
        <label class="etiquette" for="statut">Statut</label>
        <select
          id="statut"
          name="statut"
          class="champ"
          [ngModel]="statut()"
          (ngModelChange)="statut.set($event)"
        >
          <option value="">Toutes</option>
          <option value="ouverte">Ouvertes</option>
          <option value="bientot">Bientôt</option>
        </select>
      </div>
    </form>

    <div aria-live="polite">
      @if (succes()) {
        <p class="succes mt-4">{{ succes() }}</p>
      }
    </div>

    @if (erreur()) {
      <div class="erreur mt-4 flex flex-wrap items-center justify-between gap-3">
        {{ erreur() }}
        <button type="button" class="bouton-secondaire" (click)="charger()">Réessayer</button>
      </div>
    } @else if (villes(); as toutes) {
      <div class="carte mt-4 overflow-x-auto p-0 lg:overflow-visible">
        <table class="tableau">
          <caption class="sr-only">
            Villes, pharmacies, garde en cours et utilisateurs de l’app
          </caption>
          <thead>
            <tr>
              <th scope="col" class="sticky top-0 bg-white">Ville</th>
              <th scope="col" class="sticky top-0 bg-white">Statut</th>
              <th scope="col" class="sticky top-0 bg-white text-right">Pharmacies</th>
              <th scope="col" class="sticky top-0 bg-white">Garde en cours</th>
              <th scope="col" class="sticky top-0 bg-white text-right">Installations</th>
              <th scope="col" class="sticky top-0 bg-white text-right">Actifs 7&nbsp;j</th>
              <th scope="col" class="sticky top-0 bg-white text-right">Actifs 30&nbsp;j</th>
              <th scope="col" class="sticky top-0 bg-white"><span class="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            @for (v of affichees(); track v.id) {
              <tr>
                <td class="font-medium">
                  {{ v.nom }}
                  <div class="text-xs font-normal text-texte-2 tabular-nums">
                    {{ communes(v.indicateurs.communes) }}
                    <button
                      type="button"
                      class="block text-marque-fonce hover:underline"
                      [attr.aria-label]="'Modifier ' + v.nom"
                      (click)="modifier(v)"
                    >
                      Modifier
                    </button>
                  </div>
                </td>
                <td>
                  @if (v.statut === 'ouverte') {
                    <span class="pastille-verte">Ouverte</span>
                  } @else {
                    <span class="pastille-grise">Bientôt</span>
                  }
                </td>
                <td class="text-right tabular-nums">
                  {{ v.indicateurs.pharmacies | number }}
                  @if (v.indicateurs.pharmacies_sans_position > 0) {
                    <div class="text-xs whitespace-nowrap text-texte-2">
                      dont {{ v.indicateurs.pharmacies_sans_position | number }} avec position à
                      confirmer
                    </div>
                  }
                </td>
                <td>
                  @if (v.indicateurs.tour_en_cours; as t) {
                    <a
                      [routerLink]="['/gardes', t.id]"
                      class="font-medium whitespace-nowrap text-marque-fonce hover:underline"
                      >{{ periode(t.debut, t.fin) }}</a
                    >
                    <span class="text-texte-2 tabular-nums">
                      · {{ pharmaciesDeGarde(t.pharmacies) }}</span
                    >
                  } @else {
                    <span class="text-texte-2">Aucune</span>
                  }
                  @if (v.indicateurs.prochain_tour; as p) {
                    <div class="text-xs text-texte-2">
                      prochain le
                      <a [routerLink]="['/gardes', p.id]" class="hover:underline">{{
                        jour(p.debut)
                      }}</a>
                    </div>
                  }
                  @if (v.indicateurs.tours_non_publies > 0) {
                    <a
                      routerLink="/gardes"
                      [queryParams]="{ statut: 'brouillon', ville: v.id }"
                      class="block text-xs text-ocre hover:underline"
                      >{{ aPublier(v.indicateurs.tours_non_publies) }}</a
                    >
                  }
                </td>
                <td class="text-right tabular-nums">
                  {{ v.indicateurs.utilisateurs.installations | number }}
                </td>
                <td class="text-right tabular-nums">
                  {{ v.indicateurs.utilisateurs.actifs_7_jours | number }}
                </td>
                <td class="text-right tabular-nums">
                  {{ v.indicateurs.utilisateurs.actifs_30_jours | number }}
                </td>
                <td class="text-right">
                  @if (v.statut === 'bientot') {
                    <button
                      type="button"
                      class="bouton-principal whitespace-nowrap"
                      [id]="'action-' + v.id"
                      [disabled]="v.indicateurs.pharmacies === 0"
                      [attr.aria-describedby]="
                        v.indicateurs.pharmacies === 0 ? 'sans-pharmacie-' + v.id : null
                      "
                      (click)="demander(v)"
                    >
                      Ouvrir la ville
                    </button>
                    @if (v.indicateurs.pharmacies === 0) {
                      <p [id]="'sans-pharmacie-' + v.id" class="mt-1 text-xs text-texte-2">
                        Aucune pharmacie à montrer.
                      </p>
                    }
                  } @else {
                    <button
                      type="button"
                      class="bouton-secondaire whitespace-nowrap"
                      [id]="'action-' + v.id"
                      (click)="demander(v)"
                    >
                      Repasser en bientôt
                    </button>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="8" class="py-8 text-center text-texte-2">
                  @if (toutes.length === 0) {
                    Aucune ville n’est configurée.
                  } @else {
                    Aucune ville ne correspond.
                    <button
                      type="button"
                      class="ml-1 text-marque-fonce hover:underline"
                      (click)="effacerFiltres()"
                    >
                      Effacer les filtres
                    </button>
                  }
                </td>
              </tr>
            }
          </tbody>
          @if (affichees().length > 1) {
            <tfoot class="font-semibold">
              <tr>
                <td colspan="2">Total · {{ affichees().length }} villes</td>
                <td class="text-right tabular-nums">
                  {{ totaux().pharmacies | number }}
                  @if (totaux().sansPosition > 0) {
                    <div class="text-xs font-normal whitespace-nowrap text-texte-2">
                      dont {{ totaux().sansPosition | number }} avec position à confirmer
                    </div>
                  }
                </td>
                <td></td>
                <td class="text-right tabular-nums">{{ totaux().installations | number }}</td>
                <td class="text-right tabular-nums">{{ totaux().actifs7 | number }}</td>
                <td class="text-right tabular-nums">{{ totaux().actifs30 | number }}</td>
                <td></td>
              </tr>
            </tfoot>
          }
        </table>
      </div>
      <p class="mt-4 text-xs text-texte-2">
        Utilisateurs : téléphones comptés sans rien savoir de leurs propriétaires, rattachés à la
        ville choisie dans l’app. Actifs&nbsp;: au moins une ouverture sur la période.
      </p>
    } @else {
      <app-etat [charge]="true" />
    }

    <dialog
      #dialogue
      aria-labelledby="titre-confirmation"
      class="m-auto w-full max-w-md rounded-xl bg-white p-5 text-texte backdrop:bg-voile/55"
      (close)="fermee()"
      (cancel)="envoi() && $event.preventDefault()"
    >
      @if (aConfirmer(); as v) {
        <h2 id="titre-confirmation">{{ question() }}</h2>
        <p class="mt-2 text-sm">{{ consequence() }}</p>
        @if (v.statut === 'bientot' && !v.indicateurs.tour_en_cours) {
          <p class="mt-2 text-sm text-ocre">
            Aucun tour de garde en cours&nbsp;: l’app n’affichera pas de pharmacie de garde.
          </p>
        }
        @if (erreurAction()) {
          <p class="erreur mt-3" role="alert">{{ erreurAction() }}</p>
        }
        <div class="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            class="bouton-secondaire"
            autofocus
            [disabled]="envoi()"
            (click)="dialogue.close()"
          >
            Annuler
          </button>
          <button
            type="button"
            [class]="v.statut === 'bientot' ? 'bouton-principal' : 'bouton-secondaire'"
            [disabled]="envoi()"
            (click)="confirmer()"
          >
            {{
              envoi()
                ? 'Enregistrement…'
                : v.statut === 'bientot'
                  ? 'Ouvrir la ville'
                  : 'Repasser en bientôt'
            }}
          </button>
        </div>
      }
    </dialog>

    <app-formulaire-ville (enregistree)="enregistree($event)" />
  `,
})
export class Villes implements OnInit {
  private readonly territoire = inject(TerritoireService);
  private readonly locale = inject(LOCALE_ID);
  private readonly injector = inject(Injector);
  private readonly dialogue = viewChild.required<ElementRef<HTMLDialogElement>>('dialogue');
  private readonly formulaire = viewChild.required(FormulaireVille);

  protected readonly villes = signal<VilleAdmin[] | null>(null);
  protected readonly erreur = signal<string | null>(null);
  protected readonly recherche = signal('');
  protected readonly statut = signal<'' | StatutVille>('');

  protected readonly aConfirmer = signal<VilleAdmin | null>(null);
  protected readonly envoi = signal(false);
  protected readonly erreurAction = signal<string | null>(null);
  protected readonly succes = signal<string | null>(null);
  protected readonly Search = Search;

  protected readonly affichees = computed(() => {
    const texte = normaliser(this.recherche().trim());
    const statut = this.statut();
    return (this.villes() ?? []).filter(
      (v) => (!statut || v.statut === statut) && (!texte || normaliser(v.nom).includes(texte)),
    );
  });

  protected readonly totaux = computed(() =>
    this.affichees().reduce(
      (t, v) => ({
        pharmacies: t.pharmacies + v.indicateurs.pharmacies,
        sansPosition: t.sansPosition + v.indicateurs.pharmacies_sans_position,
        installations: t.installations + v.indicateurs.utilisateurs.installations,
        actifs7: t.actifs7 + v.indicateurs.utilisateurs.actifs_7_jours,
        actifs30: t.actifs30 + v.indicateurs.utilisateurs.actifs_30_jours,
      }),
      { pharmacies: 0, sansPosition: 0, installations: 0, actifs7: 0, actifs30: 0 },
    ),
  );

  protected readonly question = computed(() => {
    const v = this.aConfirmer();
    if (!v) return '';
    return v.statut === 'bientot' ? `Ouvrir ${v.nom} ?` : `Repasser ${v.nom} en « bientôt » ?`;
  });

  protected readonly consequence = computed(() => {
    const v = this.aConfirmer();
    if (!v) return '';
    const n = v.indicateurs.pharmacies;
    if (v.statut === 'bientot') {
      return n > 1
        ? `Ses ${this.nombre(n)} pharmacies apparaîtront dans l’app.`
        : 'Sa pharmacie apparaîtra dans l’app.';
    }
    if (n === 0) return 'L’app l’annoncera de nouveau comme bientôt disponible.';
    return n > 1
      ? `Ses ${this.nombre(n)} pharmacies disparaîtront de l’app.`
      : 'Sa pharmacie disparaîtra de l’app.';
  });

  ngOnInit(): void {
    void this.charger();
  }

  protected async charger(): Promise<void> {
    this.erreur.set(null);
    this.villes.set(null);
    try {
      this.villes.set(await this.territoire.villesAdmin(PAYS));
    } catch (e) {
      this.erreur.set(messageErreur(e));
    }
  }

  protected effacerFiltres(): void {
    this.recherche.set('');
    this.statut.set('');
  }

  protected ajouter(): void {
    this.succes.set(null);
    this.formulaire().creer();
  }

  protected modifier(v: VilleAdmin): void {
    this.succes.set(null);
    this.formulaire().modifier(v);
  }

  protected enregistree({ ville, creation }: VilleEnregistree): void {
    if (creation) {
      this.succes.set(`${ville.nom} est ajoutée, annoncée « bientôt » dans l’app.`);
      this.effacerFiltres();
      void this.charger();
      return;
    }
    this.succes.set(`${ville.nom} est à jour.`);
    // La réponse n'a pas les indicateurs : on garde ceux de la ligne.
    this.villes.update(
      (liste) =>
        liste?.map((x) =>
          x.id === ville.id
            ? { ...x, ...ville, indicateurs: ville.indicateurs ?? x.indicateurs }
            : x,
        ) ?? null,
    );
  }

  protected demander(v: VilleAdmin): void {
    this.succes.set(null);
    this.erreurAction.set(null);
    this.aConfirmer.set(v);
    // Le contenu (titre nommé par aria-labelledby, « Annuler » en autofocus) doit exister avant l’ouverture.
    afterNextRender(() => this.dialogue().nativeElement.showModal(), { injector: this.injector });
  }

  protected async confirmer(): Promise<void> {
    const v = this.aConfirmer();
    if (!v) return;
    const statut: StatutVille = v.statut === 'bientot' ? 'ouverte' : 'bientot';
    this.envoi.set(true);
    this.erreurAction.set(null);
    try {
      const reponse = await this.territoire.changerStatut(v.id, statut);
      const aJour: VilleAdmin = { ...v, ...reponse, statut: reponse.statut ?? statut };
      this.villes.update((liste) => liste?.map((x) => (x.id === v.id ? aJour : x)) ?? null);
      this.succes.set(
        statut === 'ouverte'
          ? `${v.nom} est ouverte dans l’app.`
          : `${v.nom} est de nouveau annoncée « bientôt ».`,
      );
      this.dialogue().nativeElement.close();
    } catch (e) {
      this.erreurAction.set(messageErreur(e));
    } finally {
      this.envoi.set(false);
    }
  }

  /** Le bouton de la ligne a pu changer (Ouvrir ↔ Repasser) : on rend le focus à celui qui est affiché. */
  protected fermee(): void {
    const id = this.aConfirmer()?.id;
    this.aConfirmer.set(null);
    if (!id) return;
    afterNextRender(() => document.getElementById(`action-${id}`)?.focus(), {
      injector: this.injector,
    });
  }

  /** « 12 → 19 déc. », ou « 28 nov. → 5 déc. » à cheval sur deux mois ; heure d'Abidjan (UTC). */
  protected periode(debut: string, fin: string): string {
    const memeMois = debut.slice(0, 7) === fin.slice(0, 7);
    const de = formatDate(debut, memeMois ? 'd' : 'd MMM', this.locale, 'UTC');
    return `${de} → ${this.jour(fin)}`;
  }

  protected jour(date: string): string {
    return formatDate(date, 'd MMM', this.locale, 'UTC');
  }

  private nombre(n: number): string {
    return formatNumber(n, this.locale);
  }

  protected communes(n: number): string {
    return pluriel(n, 'commune', 'communes');
  }

  protected pharmaciesDeGarde(n: number): string {
    return pluriel(n, 'pharmacie', 'pharmacies');
  }

  protected aPublier(n: number): string {
    return `${pluriel(n, 'tour', 'tours')} à publier`;
  }
}

/** Recherche sans tenir compte des accents ni de la casse : « bouake » trouve Bouaké. */
function normaliser(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
