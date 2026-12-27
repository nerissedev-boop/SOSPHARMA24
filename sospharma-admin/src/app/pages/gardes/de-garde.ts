import { formatDate, NgTemplateOutlet } from '@angular/common';
import { Component, LOCALE_ID, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Copy, LucideAngularModule, Search } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, ErreurApi, messageErreur } from '../../noyau/api.service';
import { telephoneLisible } from '../../noyau/libelles';
import { SessionService } from '../../noyau/session.service';
import { TerritoireService } from '../../noyau/territoire.service';
import { CompteursGardes, GardeAdmin, Pagination } from '../../noyau/types';
import { EtatChargement } from '../../ui/chargement';
import { PaginationListe } from '../../ui/pagination';
import { ListeRecherche } from '../../ui/liste-recherche';

type Periode = 'en_cours' | 'prochaine' | 'passee' | 'date';
type Etat = '' | 'non_confirmees' | 'position_a_confirmer' | 'un_numero';

const SEMAINE_MS = 7 * 24 * 3600 * 1000;

const PERIODES: { cle: Exclude<Periode, 'date'>; texte: string; decalage: number }[] = [
  { cle: 'en_cours', texte: 'En cours', decalage: 0 },
  { cle: 'prochaine', texte: 'Semaine prochaine', decalage: SEMAINE_MS },
  { cle: 'passee', texte: 'Semaine passée', decalage: -SEMAINE_MS },
];

const ETATS: { cle: Etat; texte: string; compteur: keyof CompteursGardes }[] = [
  { cle: '', texte: 'Toutes', compteur: 'toutes' },
  { cle: 'non_confirmees', texte: 'Non confirmées', compteur: 'non_confirmees' },
  { cle: 'position_a_confirmer', texte: 'Position à confirmer', compteur: 'position_a_confirmer' },
  { cle: 'un_numero', texte: 'Un seul numéro', compteur: 'un_numero' },
];

export const TAILLES_PAGE = [24, 48, 96];
/** Une page montre une ville de l'intérieur en entier, et Abidjan en trois pages. */
const PAR_PAGE_DEFAUT = 48;

/** Les cartes d'une commune sur la page affichée (null : fiche sans commune). */
interface SousGroupe {
  commune: string | null;
  gardes: GardeAdmin[];
}

/** Les cartes d'une ville sur la page affichée, par commune dans l'ordre de l'API. */
interface Groupe {
  ville: string;
  villeId: string;
  /** Le tour de la ville : une ville dont le tour est décalé se date à part. */
  tour: GardeAdmin['tour'];
  gardes: GardeAdmin[];
  communes: SousGroupe[];
}

/** Ville et commune de la dernière garde de la page d'avant (`meta.precedent` de l'API). */
interface Precedent {
  ville: string;
  commune: string | null;
}

function pluriel(n: number, un: string, plusieurs: string): string {
  return `${n} ${n > 1 ? plusieurs : un}`;
}

/**
 * Repère de la fiche : adresse, quartier, commune, sans répéter ce qui est déjà dit. Sous un
 * sous-titre de commune, la commune n'est pas répétée.
 */
export function repere(p: GardeAdmin['pharmacie'], sansCommune = false): string {
  const morceaux: string[] = [];
  for (const m of [p.adresse, p.quartier, sansCommune ? null : p.commune]) {
    if (m && !morceaux.some((deja) => deja.toLowerCase().includes(m.toLowerCase())))
      morceaux.push(m);
  }
  return morceaux.join(' · ');
}

/**
 * Regroupe les gardes de la page par ville puis par commune, dans l'ordre reçu (l'API trie par
 * ville, commune, puis nom).
 */
export function grouper(gardes: GardeAdmin[]): Groupe[] {
  const groupes: Groupe[] = [];
  for (const g of gardes) {
    let groupe = groupes.at(-1);
    if (groupe?.villeId !== g.ville.id) {
      groupe = { ville: g.ville.nom, villeId: g.ville.id, tour: g.tour, gardes: [], communes: [] };
      groupes.push(groupe);
    }
    groupe.gardes.push(g);
    const commune = g.pharmacie.commune ?? null;
    const sous = groupe.communes.at(-1);
    if (sous && sous.commune === commune) sous.gardes.push(g);
    else groupe.communes.push({ commune, gardes: [g] });
  }
  return groupes;
}

/** Une ville se lit par commune quand ses gardes en couvrent au moins deux. */
function aDesCommunes(g: Groupe): boolean {
  return g.communes.filter((c) => c.commune).length >= 2;
}

/** Une pharmacie en une ligne : nom, numéros, repère. */
export function lignePharmacie(p: GardeAdmin['pharmacie'], sansCommune = false): string {
  const numeros = p.telephones.map((t) => telephoneLisible(t.numero)).join(' / ');
  return [p.nom, numeros, repere(p, sansCommune)].filter(Boolean).join(' · ');
}

/** « de Bouaké », « d’Abidjan ». */
export function deVille(nom: string): string {
  return /^[aeiouyàâäéèêëîïôöûüh]/i.test(nom) ? `d’${nom}` : `de ${nom}`;
}

/** « lundi 1 février » devient « lundi 1er février ». */
export function avecPremier(texte: string): string {
  return texte.replace(/(^|\s)1(?=\s)/, (_, avant: string) => `${avant}1er`);
}

/**
 * La liste en texte, lisible dans WhatsApp : la période en tête, un bloc par ville en gras, puis
 * par commune en italique quand la ville en a plusieurs (comme la liste de l'Ordre), une ligne par
 * pharmacie (nom, téléphone, repère). Si les tours des villes ne couvrent pas la même période,
 * chaque ville porte la sienne.
 */
export function texteWhatsapp(
  gardes: GardeAdmin[],
  periode: (debut: string, fin: string) => string,
): string {
  const groupes = grouper(gardes);
  const premier = groupes[0]?.tour;
  const memePeriode = groupes.every(
    (g) => g.tour.debut === premier?.debut && g.tour.fin === premier?.fin,
  );
  const blocs = groupes.map((g) => {
    const titre = memePeriode
      ? `*${g.ville.toUpperCase()}*`
      : `*${g.ville.toUpperCase()}* · ${periode(g.tour.debut, g.tour.fin)}`;
    if (!aDesCommunes(g))
      return [titre, ...g.gardes.map((garde) => lignePharmacie(garde.pharmacie))].join('\n');
    const communes = g.communes.map((c) =>
      [
        `_${c.commune ?? 'Commune à préciser'}_`,
        ...c.gardes.map((garde) => lignePharmacie(garde.pharmacie, true)),
      ].join('\n'),
    );
    return [titre, ...communes].join('\n\n');
  });
  const titre =
    memePeriode && premier
      ? `Pharmacies de garde ${periode(premier.debut, premier.fin)}`
      : 'Pharmacies de garde';
  return [titre, ...blocs].join('\n\n');
}

/**
 * Pharmacies de garde à un instant, toutes villes : des cartes pour appeler et vérifier
 * (confirmation, position, numéros), avec filtres et pagination côté API.
 */
@Component({
  selector: 'app-de-garde',
  imports: [
    FormsModule,
    RouterLink,
    NgTemplateOutlet,
    LucideAngularModule,
    PaginationListe,
    EtatChargement,
    ListeRecherche,
  ],
  template: `
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1>Pharmacies de garde</h1>
        <p class="mt-1 text-sm text-texte-2 tabular-nums" aria-live="polite">
          {{ phrasePeriode() }}
        </p>
      </div>
      <button
        type="button"
        class="bouton-secondaire"
        [disabled]="!compteurs()?.toutes || copieListe() === 'encours'"
        [attr.aria-busy]="copieListe() === 'encours'"
        (click)="copierListe()"
      >
        <lucide-icon [img]="Copy" [size]="16" />
        {{ libelleCopieListe() }}
      </button>
    </div>

    <div
      class="z-10 -mx-1 mt-1 space-y-3 border-b border-filet bg-fond px-1 pt-3 pb-3 lg:sticky lg:top-0"
    >
      <div role="group" aria-label="Période" class="flex flex-wrap items-center gap-2">
        @for (p of periodes; track p.cle) {
          <button
            type="button"
            class="h-9 rounded-full px-4 text-sm font-medium"
            [class]="
              periode() === p.cle ? 'bg-texte text-white' : 'bg-surface text-texte hover:bg-filet'
            "
            [attr.aria-pressed]="periode() === p.cle"
            (click)="choisirPeriode(p.cle)"
          >
            {{ p.texte }}
          </button>
        }
        <label class="ml-1 inline-flex items-center gap-2 text-sm text-texte-2">
          ou le
          <input
            type="date"
            name="date"
            class="champ w-auto tabular-nums"
            [ngModel]="date()"
            (ngModelChange)="choisirDate($event)"
          />
        </label>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <label class="relative w-full max-w-sm">
          <span class="sr-only">Rechercher</span>
          <!-- lucide-angular recopie les classes sur le <svg> : la position va sur un conteneur. -->
          <span
            class="pointer-events-none absolute inset-y-0 left-3 flex items-center text-texte-2"
          >
            <lucide-icon [img]="Search" [size]="16" />
          </span>
          <input
            type="search"
            name="q"
            class="champ pl-9"
            placeholder="Nom, téléphone ou repère"
            [ngModel]="recherche()"
            (ngModelChange)="chercher($event)"
          />
        </label>
        @if (session.estAdmin()) {
          <div class="inline-flex items-center gap-2 text-sm text-texte-2">
            <label for="de-garde-ville">Ville</label>
            <app-liste-recherche
              name="ville"
              idChamp="de-garde-ville"
              class="min-w-52"
              choixVide="Toutes les villes"
              [options]="territoire.villes()"
              [ngModel]="ville()"
              (ngModelChange)="choisirVille($event)"
            />
          </div>
        }
        <div role="group" aria-label="État" class="flex flex-wrap gap-2">
          @for (e of etats; track e.cle) {
            <button
              type="button"
              class="h-9 rounded-full px-3 text-sm font-medium tabular-nums"
              [class]="
                etat() === e.cle ? 'bg-texte text-white' : 'bg-surface text-texte hover:bg-filet'
              "
              [attr.aria-pressed]="etat() === e.cle"
              (click)="choisirEtat(e.cle)"
            >
              {{ e.texte }}{{ compteurs() ? ' · ' + compteurs()![e.compteur] : '' }}
            </button>
          }
        </div>
      </div>
    </div>
    <p class="sr-only" aria-live="polite">{{ annonce() }}</p>

    @if (erreurCopie()) {
      <p class="erreur mb-3" role="alert">{{ erreurCopie() }}</p>
    }
    <app-etat [charge]="charge() && gardes().length === 0" [erreur]="erreur()" />
    @if (erreur()) {
      <button type="button" class="bouton-secondaire mt-3" (click)="charger(pageDemandee)">
        Réessayer
      </button>
    }

    @if (!charge() && !erreur() && gardes().length === 0) {
      <div class="rounded-xl bg-white p-8 text-center text-sm text-texte-2">
        @if (filtre()) {
          <p>Aucune pharmacie de garde ne correspond à ces filtres.</p>
          <button type="button" class="bouton-secondaire mt-3" (click)="effacer()">
            Effacer les filtres
          </button>
        } @else {
          <p>Aucun tour publié ne couvre cette date.</p>
          <a routerLink="/gardes" class="mt-2 inline-block text-marque-fonce hover:underline"
            >Voir les tours de garde</a
          >
        }
      </div>
    }

    <div
      [attr.aria-busy]="charge()"
      class="transition-opacity duration-150 motion-reduce:transition-none"
      [class.opacity-60]="charge()"
    >
      @for (g of groupes(); track g.villeId; let premierGroupe = $first) {
        <section class="mt-8 first:mt-4" [attr.aria-label]="g.ville">
          <div class="flex items-baseline justify-between gap-3 border-b border-filet pb-2">
            <h2 class="text-base font-bold">
              {{ g.ville }}{{ premierGroupe && suiteDe(g.villeId) ? ' (suite)' : '' }}
              @if (periodeDecalee(g)) {
                <span class="ml-2 text-sm font-normal text-ocre tabular-nums"
                  >Tour du {{ quand(g.tour.debut) }} au {{ quand(g.tour.fin) }}</span
                >
              }
            </h2>
            <span class="text-sm text-texte-2 tabular-nums">{{ compteVille(g.villeId) }}</span>
          </div>
          @if (avecCommunes(g)) {
            @for (c of g.communes; track c.commune; let premiereCommune = $first) {
              <h3 class="mt-4 mb-2 text-sm font-semibold text-texte-2 tabular-nums">
                {{ c.commune ?? 'Commune à préciser'
                }}{{
                  premierGroupe && premiereCommune && suiteDe(g.villeId, c.commune)
                    ? ' (suite)'
                    : ''
                }}{{ compteCommune(g.villeId, c.commune) }}
              </h3>
              <div class="grid grid-cols-[repeat(auto-fill,minmax(17.5rem,1fr))] gap-3">
                @for (garde of c.gardes; track garde.id) {
                  <ng-container
                    *ngTemplateOutlet="carte; context: { $implicit: garde, sousCommune: true }"
                  />
                }
              </div>
            }
          } @else {
            <div class="mt-3 grid grid-cols-[repeat(auto-fill,minmax(17.5rem,1fr))] gap-3">
              @for (garde of g.gardes; track garde.id) {
                <ng-container
                  *ngTemplateOutlet="carte; context: { $implicit: garde, sousCommune: false }"
                />
              }
            </div>
          }
        </section>
      }
    </div>

    <!-- Une carte : la ligne WhatsApp mise en page (nom, numéros, repère), puis ce qui reste à vérifier. -->
    <ng-template #carte let-garde let-sousCommune="sousCommune">
      @let p = garde.pharmacie;
      <article class="flex flex-col gap-2 rounded-xl bg-white p-4">
        <div class="flex items-start justify-between gap-2">
          <p
            role="heading"
            [attr.aria-level]="sousCommune ? 4 : 3"
            class="text-base leading-snug font-semibold"
          >
            <a [routerLink]="['/pharmacies', p.id]" class="hover:underline">{{ p.nom }}</a>
          </p>
          <button
            type="button"
            class="h-8 flex-none rounded-lg bg-surface px-3 text-sm font-medium hover:bg-filet"
            [attr.aria-label]="'Copier ' + p.nom"
            (click)="copier(garde)"
          >
            {{ copiee() === garde.id ? 'Copiée' : 'Copier' }}
          </button>
        </div>
        <p class="text-sm leading-snug text-texte-2">
          {{ repere(p, sousCommune) || 'Repère à relever' }}
        </p>
        <ul class="space-y-1 text-sm tabular-nums">
          @for (t of p.telephones; track t.numero) {
            <li class="flex justify-between gap-2">
              <a
                [href]="'tel:' + t.numero"
                class="text-marque-fonce hover:underline"
                [class.font-semibold]="t.principal"
                >{{ lisible(t.numero) }}</a
              >
              <span class="text-xs text-texte-3">{{
                t.principal ? 'principal' : t.whatsapp ? 'WhatsApp' : ''
              }}</span>
            </li>
          } @empty {
            <li class="text-ocre">Aucun numéro</li>
          }
        </ul>
        <p class="text-xs text-texte-2 tabular-nums">
          @if (garde.confirmee_le) {
            <span class="font-medium text-marque-fonce"
              >Confirmée le {{ confirmee(garde.confirmee_le) }}</span
            >
          } @else {
            Pas encore confirmée
          }
          @if (p.position === 'approximative') {
            · Position approximative
          } @else if (p.position === 'a_confirmer') {
            · Position à confirmer
          }
        </p>
      </article>
    </ng-template>

    @if (pagination(); as pg) {
      @if (pg.total > 0) {
        <div class="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-filet">
          <label class="inline-flex items-center gap-2 pt-4 text-sm text-texte-2">
            Par page
            <select
              name="par_page"
              class="champ w-auto"
              [ngModel]="parPage()"
              (ngModelChange)="choisirParPage($event)"
            >
              @for (t of tailles; track t) {
                <option [ngValue]="t">{{ t }}</option>
              }
            </select>
          </label>
          <app-pagination class="grow" [pagination]="pg" (page)="charger($event)" />
        </div>
      }
    }
  `,
})
export class DeGarde implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly locale = inject(LOCALE_ID);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly session = inject(SessionService);
  protected readonly territoire = inject(TerritoireService);

  protected readonly periodes = PERIODES;
  protected readonly etats = ETATS;
  protected readonly tailles = TAILLES_PAGE;
  protected readonly Copy = Copy;
  protected readonly Search = Search;
  protected readonly repere = repere;
  protected readonly lisible = telephoneLisible;

  protected readonly periode = signal<Periode>('en_cours');
  protected readonly date = signal('');
  protected readonly recherche = signal('');
  protected readonly ville = signal('');
  protected readonly etat = signal<Etat>('');
  protected readonly parPage = signal(PAR_PAGE_DEFAUT);
  /** Page de la dernière demande, pour « Réessayer » après une erreur. */
  protected pageDemandee = 1;

  protected readonly gardes = signal<GardeAdmin[]>([]);
  protected readonly pagination = signal<Pagination | null>(null);
  protected readonly compteurs = signal<CompteursGardes | null>(null);
  protected readonly precedent = signal<Precedent | null>(null);
  protected readonly charge = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly copiee = signal<string | null>(null);
  protected readonly copieListe = signal<'' | 'encours' | 'faite'>('');
  protected readonly erreurCopie = signal<string | null>(null);
  /** Lu par les lecteurs d'écran : ce qui vient d'être copié. */
  protected readonly annonce = signal('');

  protected readonly groupes = computed(() => grouper(this.gardes()));
  protected readonly filtre = computed(
    () => !!(this.recherche().trim() || this.ville() || this.etat()),
  );
  /** Le libellé dit ce qui part : la copie suit la période et la ville, jamais l'état ni la recherche. */
  protected readonly libelleCopieListe = computed(() => {
    if (this.copieListe() === 'encours') return 'Copie en cours…';
    if (this.copieListe() === 'faite') return 'Liste copiée pour WhatsApp';
    const ville = this.territoire.villes().find((v) => v.id === this.ville());
    return ville
      ? `Copier la liste ${deVille(ville.nom)} pour WhatsApp`
      : 'Copier toute la liste pour WhatsApp';
  });

  /** La période du tour affiché (celle de la première garde reçue), sinon le jour demandé. */
  protected readonly phrasePeriode = computed(() => {
    const premiere = this.gardes()[0];
    const c = this.compteurs();
    if (premiere) {
      const villes = c && c.villes > 1 ? ` · ${pluriel(c.villes, 'ville', 'villes')}` : '';
      return `Tour du ${this.quand(premiere.tour.debut)} au ${this.quand(premiere.tour.fin)}${villes}`;
    }
    if (this.charge() || this.erreur()) return '';
    const jour = avecPremier(formatDate(this.instant(), 'EEEE d MMMM', this.locale));
    return c?.toutes ? `Gardes du ${jour}` : `Aucun tour publié le ${jour}`;
  });

  private minuterie: ReturnType<typeof setTimeout> | undefined;
  /** Seule la dernière réponse compte : une recherche tapée vite ne laisse pas d'ancien résultat. */
  private demande = 0;

  ngOnInit(): void {
    this.lireAdresse();
    void this.territoire.charger();
    void this.charger(this.pageDemandee);
  }

  /** Reprend les filtres et la page de l'adresse : on les retrouve au retour d'une fiche. */
  private lireAdresse(): void {
    const q = this.route.snapshot.queryParamMap;
    const date = q.get('date') ?? '';
    const periode = q.get('periode');
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      this.date.set(date);
      this.periode.set('date');
    } else if (PERIODES.some((p) => p.cle === periode)) {
      this.periode.set(periode as Periode);
    }
    this.recherche.set(q.get('q') ?? '');
    this.ville.set(q.get('ville') ?? '');
    const etat = q.get('etat') ?? '';
    if (ETATS.some((e) => e.cle === etat)) this.etat.set(etat as Etat);
    const parPage = Number(q.get('par_page'));
    if (TAILLES_PAGE.includes(parPage)) this.parPage.set(parPage);
    const page = Number(q.get('page'));
    if (Number.isInteger(page) && page > 1) this.pageDemandee = page;
  }

  /** Écrit les filtres dans l'adresse, sans ajouter d'entrée à l'historique. */
  private ecrireAdresse(page: number): void {
    const periode = this.periode();
    const queryParams = {
      periode: periode === 'en_cours' || periode === 'date' ? null : periode,
      date: periode === 'date' ? this.date() : null,
      q: this.recherche().trim() || null,
      ville: this.ville() || null,
      etat: this.etat() || null,
      par_page: this.parPage() === PAR_PAGE_DEFAUT ? null : this.parPage(),
      page: page > 1 ? page : null,
    };
    void this.router
      .navigate([], { relativeTo: this.route, queryParams, replaceUrl: true })
      .catch(() => undefined);
  }

  ngOnDestroy(): void {
    clearTimeout(this.minuterie);
  }

  /** Instant envoyé à l'API : maintenant, une semaine avant ou après, ou midi du jour choisi. */
  protected instant(): string {
    const p = this.periode();
    if (p === 'date' && this.date()) return new Date(`${this.date()}T12:00:00`).toISOString();
    const decalage = PERIODES.find((x) => x.cle === p)?.decalage ?? 0;
    return new Date(Date.now() + decalage).toISOString();
  }

  /** Sous un filtre d'état : « 2 sur 3 », pour que l'en-tête ne contredise pas les cartes. */
  protected compteVille(villeId: string): string {
    const c = this.compteurs();
    const n = c?.par_ville[villeId];
    if (n === undefined) return '';
    const filtre = c?.par_ville_filtre?.[villeId];
    return this.etat() && filtre !== undefined
      ? `${filtre} sur ${n}`
      : pluriel(n, 'pharmacie', 'pharmacies');
  }

  /**
   * Sous-titres de commune : quand l'API compte au moins deux communes dans la ville (toute la
   * liste, pas seulement la page), sinon d'après la page.
   */
  protected avecCommunes(g: Groupe): boolean {
    const communes = this.compteurs()?.par_commune?.[g.villeId];
    return communes ? Object.keys(communes).length >= 2 : aDesCommunes(g);
  }

  protected compteCommune(villeId: string, commune: string | null): string {
    const n = commune ? this.compteurs()?.par_commune?.[villeId]?.[commune] : undefined;
    return n === undefined ? '' : ` · ${n}`;
  }

  /** La page commence au milieu de cette ville (et de cette commune) : « (suite) ». */
  protected suiteDe(villeId: string, commune?: string | null): boolean {
    const avant = this.precedent();
    if (!avant || avant.ville !== villeId) return false;
    return commune === undefined || avant.commune === commune;
  }

  /** Une ville dont le tour ne couvre pas la période annoncée en tête de page. */
  protected periodeDecalee(g: Groupe): boolean {
    const tete = this.gardes()[0]?.tour;
    return !!tete && (g.tour.debut !== tete.debut || g.tour.fin !== tete.fin);
  }

  protected confirmee(iso: string): string {
    return avecPremier(formatDate(iso, 'd MMM HH:mm', this.locale));
  }

  protected choisirPeriode(p: Exclude<Periode, 'date'>): void {
    this.periode.set(p);
    this.date.set('');
    void this.charger(1);
  }

  protected choisirDate(jour: string): void {
    this.date.set(jour);
    this.periode.set(jour ? 'date' : 'en_cours');
    void this.charger(1);
  }

  protected chercher(texte: string): void {
    this.recherche.set(texte);
    clearTimeout(this.minuterie);
    const propre = texte.trim();
    // L'API demande 2 caractères au moins : en dessous, on attend la suite.
    if (propre.length === 1) return;
    this.minuterie = setTimeout(() => void this.charger(1), 300);
  }

  protected choisirVille(id: string): void {
    this.ville.set(id);
    void this.charger(1);
  }

  protected choisirEtat(e: Etat): void {
    this.etat.set(e);
    void this.charger(1);
  }

  protected choisirParPage(n: number): void {
    this.parPage.set(Number(n));
    void this.charger(1);
  }

  protected effacer(): void {
    this.recherche.set('');
    this.ville.set('');
    this.etat.set('');
    void this.charger(1);
  }

  private parametres(page: number, parPage: number) {
    const q = this.recherche().trim();
    return {
      instant: this.instant(),
      'filter[ville]': this.ville(),
      'filter[etat]': this.etat(),
      q: q.length >= 2 ? q : '',
      page,
      per_page: parPage,
    };
  }

  protected async charger(page: number): Promise<void> {
    const demande = ++this.demande;
    this.pageDemandee = page;
    this.ecrireAdresse(page);
    this.charge.set(true);
    this.erreur.set(null);
    try {
      const r = await firstValueFrom(
        this.api.page<GardeAdmin>('admin/gardes', this.parametres(page, this.parPage())),
      );
      if (demande !== this.demande) return;
      this.gardes.set(r.donnees);
      this.pagination.set(r.pagination);
      this.compteurs.set((r.meta?.['compteurs'] as CompteursGardes | undefined) ?? null);
      this.precedent.set((r.meta?.['precedent'] as Precedent | undefined) ?? null);
      this.copieListe.set('');
    } catch (e) {
      if (demande !== this.demande) return;
      // Rien d'une autre période ne reste affiché sous le message d'erreur.
      this.gardes.set([]);
      this.pagination.set(null);
      this.compteurs.set(null);
      this.precedent.set(null);
      this.erreur.set(messageErreur(e));
    } finally {
      if (demande === this.demande) this.charge.set(false);
    }
  }

  protected async copier(garde: GardeAdmin): Promise<void> {
    this.erreurCopie.set(null);
    try {
      await this.ecrire(lignePharmacie(garde.pharmacie));
      this.copiee.set(garde.id);
      this.annonce.set(`${garde.pharmacie.nom} copiée.`);
    } catch (e) {
      this.erreurCopie.set(this.messageCopie(e));
    }
  }

  /**
   * Toute la liste de la période (et de la ville choisie), pas seulement la page : on lit les pages
   * de 100 jusqu'au bout. Ni l'état ni la recherche : la liste diffusée n'est jamais amputée.
   */
  protected async copierListe(): Promise<void> {
    this.copieListe.set('encours');
    this.erreurCopie.set(null);
    try {
      const toutes: GardeAdmin[] = [];
      for (let page = 1; ; page++) {
        const r = await firstValueFrom(
          this.api.page<GardeAdmin>('admin/gardes', {
            instant: this.instant(),
            'filter[ville]': this.ville(),
            page,
            per_page: 100,
          }),
        );
        toutes.push(...r.donnees);
        if (page >= r.pagination.last_page) break;
      }
      await this.ecrire(
        texteWhatsapp(toutes, (debut, fin) => `du ${this.quand(debut)} au ${this.quand(fin)}`),
      );
      this.copieListe.set('faite');
      this.annonce.set('Liste copiée pour WhatsApp.');
    } catch (e) {
      this.copieListe.set('');
      this.erreurCopie.set(this.messageCopie(e));
    }
  }

  private messageCopie(e: unknown): string {
    return e instanceof ErreurApi || !(e instanceof Error) ? messageErreur(e) : e.message;
  }

  private async ecrire(texte: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(texte);
    } catch {
      throw new Error('Le navigateur a refusé la copie. Réessayez depuis cette fenêtre.');
    }
  }

  protected quand(iso: string): string {
    return avecPremier(formatDate(iso, 'EEEE d MMMM HH:mm', this.locale));
  }
}
