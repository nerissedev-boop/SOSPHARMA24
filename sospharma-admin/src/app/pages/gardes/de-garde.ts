import { DatePipe, formatDate } from '@angular/common';
import { Component, LOCALE_ID, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Copy, LucideAngularModule, Search } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, ErreurApi, messageErreur } from '../../noyau/api.service';
import { telephoneLisible } from '../../noyau/libelles';
import { SessionService } from '../../noyau/session.service';
import { TerritoireService } from '../../noyau/territoire.service';
import { CompteursGardes, GardeAdmin, Pagination } from '../../noyau/types';
import { EtatChargement } from '../../ui/chargement';
import { PaginationListe } from '../../ui/pagination';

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
  { cle: 'un_numero', texte: 'Un numéro au plus', compteur: 'un_numero' },
];

export const TAILLES_PAGE = [12, 24, 48];

/** Les cartes d'une ville sur la page affichée. */
interface Groupe {
  ville: string;
  villeId: string;
  gardes: GardeAdmin[];
}

function pluriel(n: number, un: string, plusieurs: string): string {
  return `${n} ${n > 1 ? plusieurs : un}`;
}

/** Repère de la fiche : adresse, quartier, commune, sans répéter ce qui est déjà dit. */
export function repere(p: GardeAdmin['pharmacie']): string {
  const morceaux: string[] = [];
  for (const m of [p.adresse, p.quartier, p.commune]) {
    if (m && !morceaux.some((deja) => deja.toLowerCase().includes(m.toLowerCase())))
      morceaux.push(m);
  }
  return morceaux.join(' · ');
}

/** Regroupe les gardes de la page par ville, dans l'ordre reçu (l'API trie par ville puis par nom). */
export function grouper(gardes: GardeAdmin[]): Groupe[] {
  const groupes: Groupe[] = [];
  for (const g of gardes) {
    const dernier = groupes.at(-1);
    if (dernier?.villeId === g.ville.id) dernier.gardes.push(g);
    else groupes.push({ ville: g.ville.nom, villeId: g.ville.id, gardes: [g] });
  }
  return groupes;
}

/** Une pharmacie en une ligne : nom, numéros, repère. */
export function lignePharmacie(p: GardeAdmin['pharmacie']): string {
  const numeros = p.telephones.map((t) => telephoneLisible(t.numero)).join(' / ');
  return [p.nom, numeros, repere(p)].filter(Boolean).join(' · ');
}

/**
 * La liste en texte, lisible dans WhatsApp : la période en tête, un bloc par ville, une ligne par
 * pharmacie dans l'ordre de la liste de l'Ordre (nom, téléphone, repère).
 */
export function texteWhatsapp(gardes: GardeAdmin[], periode: string): string {
  const blocs = grouper(gardes).map((g) => {
    return [
      g.ville.toUpperCase(),
      ...g.gardes.map((garde) => lignePharmacie(garde.pharmacie)),
    ].join('\n');
  });
  return [`Pharmacies de garde ${periode}`, ...blocs].join('\n\n');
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
    DatePipe,
    LucideAngularModule,
    PaginationListe,
    EtatChargement,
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
        (click)="copierListe()"
      >
        <lucide-icon [img]="Copy" [size]="16" />
        {{ libelleCopieListe() }}
      </button>
    </div>

    <div class="sticky top-0 z-10 -mx-1 mt-4 space-y-3 bg-fond px-1 pb-3">
      <div role="group" aria-label="Période" class="flex flex-wrap items-center gap-2">
        @for (p of periodes; track p.cle) {
          <button
            type="button"
            class="h-9 rounded-full px-4 text-sm"
            [class]="
              periode() === p.cle
                ? 'bg-texte font-semibold text-white'
                : 'bg-surface text-texte hover:bg-filet'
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
          <lucide-icon
            [img]="Search"
            [size]="16"
            class="pointer-events-none absolute top-2.5 left-3 text-texte-2"
          />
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
          <label class="inline-flex items-center gap-2 text-sm text-texte-2">
            Ville
            <select
              name="ville"
              class="champ w-auto min-w-44"
              [ngModel]="ville()"
              (ngModelChange)="choisirVille($event)"
            >
              <option value="">Toutes les villes</option>
              @for (v of territoire.villes(); track v.id) {
                <option [value]="v.id">{{ v.nom }}</option>
              }
            </select>
          </label>
        }
        <div role="group" aria-label="État" class="flex flex-wrap gap-2">
          @for (e of etats; track e.cle) {
            <button
              type="button"
              class="h-9 rounded-full px-3 text-sm tabular-nums"
              [class]="
                etat() === e.cle
                  ? 'bg-texte font-semibold text-white'
                  : 'bg-surface text-texte hover:bg-filet'
              "
              [attr.aria-pressed]="etat() === e.cle"
              (click)="choisirEtat(e.cle)"
            >
              {{ e.texte }}{{ e.cle && compteurs() ? ' · ' + compteurs()![e.compteur] : '' }}
            </button>
          }
        </div>
      </div>

      @if (compteurs(); as c) {
        <p class="text-sm text-texte-2 tabular-nums" aria-live="polite">{{ resume(c) }}</p>
      }
    </div>

    @if (erreurCopie()) {
      <p class="erreur mb-3" role="alert">{{ erreurCopie() }}</p>
    }
    <app-etat [charge]="charge()" [erreur]="erreur()" />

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

    @for (g of groupes(); track g.villeId) {
      <section class="mt-4" [attr.aria-label]="g.ville">
        <div class="flex items-baseline justify-between gap-3 border-b border-filet pb-1.5">
          <h2 class="text-base font-bold">{{ g.ville }}</h2>
          <span class="text-sm text-texte-2 tabular-nums">{{ compteVille(g.villeId) }}</span>
        </div>
        <div class="mt-3 grid grid-cols-[repeat(auto-fill,minmax(17.5rem,1fr))] gap-3">
          @for (garde of g.gardes; track garde.id) {
            @let p = garde.pharmacie;
            <article class="flex flex-col gap-2.5 rounded-xl bg-white p-4">
              <div class="flex items-start justify-between gap-2">
                <h3 class="text-[0.95rem] leading-snug font-bold">
                  <a [routerLink]="['/pharmacies', p.id]" class="hover:underline">{{ p.nom }}</a>
                </h3>
                <span
                  class="inline-flex h-5.5 min-w-7.5 flex-none items-center justify-center rounded-md bg-alerte-clair px-1.5 text-xs font-bold text-alerte-texte"
                  title="De garde"
                  >24</span
                >
              </div>
              <p class="text-sm leading-snug text-texte-2">
                {{ repere(p) || 'Repère à relever' }}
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
              <div class="flex flex-wrap gap-1.5">
                @if (garde.confirmee_le) {
                  <span class="pastille-verte tabular-nums"
                    >Confirmée le {{ garde.confirmee_le | date: 'd MMM HH:mm' }}</span
                  >
                } @else {
                  <span class="pastille-ocre">Pas encore confirmée</span>
                }
                @switch (p.position) {
                  @case ('relevee') {
                    <span class="pastille-grise">Position relevée</span>
                  }
                  @case ('approximative') {
                    <span class="pastille-ocre">Position approximative</span>
                  }
                  @default {
                    <span class="pastille-ocre">Position à confirmer</span>
                  }
                }
              </div>
              <div
                class="mt-auto flex items-center justify-between gap-2 border-t border-filet pt-2.5 text-sm"
              >
                <a [routerLink]="['/pharmacies', p.id]" class="text-marque-fonce hover:underline"
                  >Ouvrir la fiche</a
                >
                <button
                  type="button"
                  class="rounded-lg bg-surface-2 px-2.5 py-1.5 text-[0.8rem] hover:bg-filet"
                  (click)="copier(garde)"
                >
                  {{ copiee() === garde.id ? 'Copiée' : 'Copier' }}
                </button>
              </div>
            </article>
          }
        </div>
      </section>
    }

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
  protected readonly parPage = signal(TAILLES_PAGE[0]);

  protected readonly gardes = signal<GardeAdmin[]>([]);
  protected readonly pagination = signal<Pagination | null>(null);
  protected readonly compteurs = signal<CompteursGardes | null>(null);
  protected readonly charge = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly copiee = signal<string | null>(null);
  protected readonly copieListe = signal<'' | 'encours' | 'faite'>('');
  protected readonly erreurCopie = signal<string | null>(null);

  protected readonly groupes = computed(() => grouper(this.gardes()));
  protected readonly filtre = computed(
    () => !!(this.recherche().trim() || this.ville() || this.etat()),
  );
  protected readonly libelleCopieListe = computed(() =>
    this.copieListe() === 'faite' ? 'Liste copiée pour WhatsApp' : 'Copier la liste pour WhatsApp',
  );

  /** La période du tour affiché (celle de la première garde reçue), sinon l'instant demandé. */
  protected readonly phrasePeriode = computed(() => {
    const premiere = this.gardes()[0];
    if (premiere)
      return `Tour du ${this.quand(premiere.tour.debut)} au ${this.quand(premiere.tour.fin)}`;
    return `Gardes publiées le ${this.quand(this.instant())}`;
  });

  private minuterie: ReturnType<typeof setTimeout> | undefined;
  /** Seule la dernière réponse compte : une recherche tapée vite ne laisse pas d'ancien résultat. */
  private demande = 0;

  ngOnInit(): void {
    void this.territoire.charger();
    void this.charger(1);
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

  protected resume(c: CompteursGardes): string {
    return [
      `${pluriel(c.toutes, 'pharmacie', 'pharmacies')} de garde`,
      pluriel(c.villes, 'ville', 'villes'),
      pluriel(c.non_confirmees, 'non confirmée', 'non confirmées'),
      pluriel(c.position_a_confirmer, 'position à confirmer', 'positions à confirmer'),
    ].join(' · ');
  }

  protected compteVille(villeId: string): string {
    const n = this.compteurs()?.par_ville[villeId];
    return n === undefined ? '' : pluriel(n, 'pharmacie', 'pharmacies');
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
      this.copieListe.set('');
    } catch (e) {
      if (demande !== this.demande) return;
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
    } catch (e) {
      this.erreurCopie.set(this.messageCopie(e));
    }
  }

  /** Toute la liste filtrée, pas seulement la page : on lit les pages de 100 jusqu'au bout. */
  protected async copierListe(): Promise<void> {
    this.copieListe.set('encours');
    this.erreurCopie.set(null);
    try {
      const toutes: GardeAdmin[] = [];
      for (let page = 1; ; page++) {
        const r = await firstValueFrom(
          this.api.page<GardeAdmin>('admin/gardes', this.parametres(page, 100)),
        );
        toutes.push(...r.donnees);
        if (page >= r.pagination.last_page) break;
      }
      const premiere = toutes[0];
      const periode = premiere
        ? `du ${this.quand(premiere.tour.debut)} au ${this.quand(premiere.tour.fin)}`
        : '';
      await this.ecrire(texteWhatsapp(toutes, periode));
      this.copieListe.set('faite');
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

  private quand(iso: string): string {
    return formatDate(iso, 'EEEE d MMMM HH:mm', this.locale);
  }
}
