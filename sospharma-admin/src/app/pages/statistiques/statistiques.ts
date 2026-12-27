import { DatePipe, DecimalPipe, formatDate } from '@angular/common';
import { Component, LOCALE_ID, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiService, messageErreur } from '../../noyau/api.service';
import { TerritoireService } from '../../noyau/territoire.service';
import { Regroupement, StatistiquesUtilisateurs } from '../../noyau/types';
import { EtatChargement } from '../../ui/chargement';
import { CourbeActifs } from './courbe-actifs';
import { ListeRecherche } from '../../ui/liste-recherche';

export type Periode = '30j' | '90j' | '12m' | 'dates';

/** Regroupement lisible pour chaque période : 30 points, 13 semaines, 12 mois. */
const REGROUPEMENT_CONSEILLE: Record<Exclude<Periode, 'dates'>, Regroupement> = {
  '30j': 'jour',
  '90j': 'semaine',
  '12m': 'mois',
};

const UNITE: Record<Regroupement, string> = { jour: 'jour', semaine: 'semaine', mois: 'mois' };

/** Jour Y-m-d en UTC : celui de l'API et d'Abidjan, quel que soit le fuseau du navigateur. */
export function jourUtc(instant: Date): string {
  return instant.toISOString().slice(0, 10);
}

/** Bornes d'une période prédéfinie, jour de `maintenant` compris, en jours UTC. */
export function bornes(
  periode: Exclude<Periode, 'dates'>,
  maintenant: Date,
): { du: string; au: string } {
  const [a, m, j] = [
    maintenant.getUTCFullYear(),
    maintenant.getUTCMonth(),
    maintenant.getUTCDate(),
  ];
  const au = jourUtc(new Date(Date.UTC(a, m, j)));
  if (periode === '12m') return { du: jourUtc(new Date(Date.UTC(a, m - 11, 1))), au };
  return { du: jourUtc(new Date(Date.UTC(a, m, j - (periode === '30j' ? 29 : 89)))), au };
}

/** Téléphones qui ont installé puis ouvert l'app, comptés sans rien savoir de leurs propriétaires. */
@Component({
  selector: 'app-statistiques',
  imports: [FormsModule, DatePipe, DecimalPipe, EtatChargement, CourbeActifs, ListeRecherche],
  template: `
    <h1>Statistiques</h1>
    <p class="mt-1 text-sm text-texte-2">Installations et ouvertures de l’app grand public.</p>

    <form class="carte mt-5 flex flex-wrap items-end gap-3" (ngSubmit)="charger()">
      <div>
        <label class="etiquette" for="periode">Période</label>
        <select
          id="periode"
          name="periode"
          class="champ"
          [(ngModel)]="periode"
          (change)="periodeChoisie()"
        >
          <option value="30j">30 derniers jours</option>
          <option value="90j">90 derniers jours</option>
          <option value="12m">12 derniers mois</option>
          <option value="dates">Dates choisies</option>
        </select>
      </div>
      @if (periode === 'dates') {
        <div>
          <label class="etiquette" for="du">Du</label>
          <input
            id="du"
            name="du"
            type="date"
            class="champ"
            [attr.aria-invalid]="!!erreurDates()"
            [attr.aria-describedby]="erreurDates() ? 'erreur-dates' : null"
            [(ngModel)]="du"
            (change)="charger()"
          />
        </div>
        <div>
          <label class="etiquette" for="au">Au</label>
          <input
            id="au"
            name="au"
            type="date"
            class="champ"
            [attr.aria-invalid]="!!erreurDates()"
            [attr.aria-describedby]="erreurDates() ? 'erreur-dates' : null"
            [(ngModel)]="au"
            (change)="charger()"
          />
        </div>
      }
      <div>
        <label class="etiquette" for="regroupement">Par</label>
        <select
          id="regroupement"
          name="regroupement"
          class="champ"
          [(ngModel)]="regroupement"
          (change)="charger()"
        >
          <option value="jour">Jour</option>
          <option value="semaine">Semaine</option>
          <option value="mois">Mois</option>
        </select>
      </div>
      <div>
        <label class="etiquette" for="ville">Ville</label>
        <app-liste-recherche
          name="ville"
          idChamp="ville"
          choixVide="Toutes les villes"
          [options]="territoire.villes()"
          [(ngModel)]="ville"
          (ngModelChange)="charger()"
        />
      </div>
      @if (erreurDates()) {
        <p id="erreur-dates" class="w-full text-sm text-alerte-texte" role="alert">
          {{ erreurDates() }}
        </p>
      }
    </form>

    @if (erreur()) {
      <div class="erreur mt-4 flex flex-wrap items-center justify-between gap-3">
        {{ erreur() }}
        <button type="button" class="bouton-secondaire" (click)="charger()">Réessayer</button>
      </div>
    } @else if (stats(); as s) {
      <div [class.opacity-60]="charge()" [attr.aria-busy]="charge()">
        <div aria-live="polite">
          @if (s.totaux.installations === 0) {
            <p class="carte mt-4 text-center text-texte-2">
              Aucun téléphone n’a encore installé l’app{{ ville ? ' dans cette ville' : '' }}.
            </p>
          } @else {
            <p class="mt-5 tabular-nums">
              <strong>{{ s.totaux.installations | number }}</strong>
              {{ pluriel(s.totaux.installations, 'installation') }} ·
              <strong>{{ s.totaux.actifs_jour | number }}</strong>
              {{ pluriel(s.totaux.actifs_jour, 'actif') }} {{ jourDeFin() }} ·
              <strong>{{ s.totaux.actifs_7_jours | number }}</strong> sur 7 jours ·
              <strong>{{ s.totaux.actifs_30_jours | number }}</strong> sur 30 jours
            </p>
            <p class="mt-1 text-sm text-texte-2 tabular-nums">
              Installations : {{ s.totaux.par_plateforme.android | number }} Android ·
              {{ s.totaux.par_plateforme.ios | number }} iOS
              @if (s.totaux.par_plateforme.inconnue) {
                · {{ s.totaux.par_plateforme.inconnue | number }} sans plateforme connue
              }
            </p>
          }
        </div>

        @if (s.totaux.installations > 0) {
          <section class="carte mt-4">
            <h2 class="text-sm font-semibold">Actifs par {{ unite() }}</h2>
            @if (aucuneOuverture()) {
              <p class="mt-2 text-sm text-texte-2">Aucune ouverture de l’app sur la période.</p>
            } @else if (s.series.length > 1) {
              <div class="mt-3">
                <app-courbe-actifs [series]="s.series" [titre]="'Actifs par ' + unite()" />
              </div>
            }
          </section>

          <div class="carte mt-4 max-h-96 overflow-auto p-0">
            <table class="tableau tabular-nums">
              <caption class="sr-only">
                {{
                  legende()
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col" class="sticky top-0 bg-white">Période</th>
                  <th scope="col" class="sticky top-0 bg-white text-right">Installations</th>
                  <th scope="col" class="sticky top-0 bg-white text-right">Actifs</th>
                  <th scope="col" class="sticky top-0 bg-white text-right">Android</th>
                  <th scope="col" class="sticky top-0 bg-white text-right">iOS</th>
                </tr>
              </thead>
              <tbody>
                @for (l of s.series; track l.debut) {
                  <tr>
                    <td class="whitespace-nowrap">
                      @switch (s.periode.regroupement) {
                        @case ('mois') {
                          {{ l.debut | date: 'MMMM y' }}
                        }
                        @case ('semaine') {
                          Semaine du {{ l.debut | date: 'd MMM y' }}
                        }
                        @default {
                          {{ l.debut | date: 'EEE d MMM y' }}
                        }
                      }
                    </td>
                    <td class="text-right">{{ l.installations | number }}</td>
                    <td class="text-right">{{ l.actifs | number }}</td>
                    <td class="text-right">{{ l.actifs_android | number }}</td>
                    <td class="text-right">{{ l.actifs_ios | number }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>
    } @else {
      <app-etat [charge]="charge()" />
    }

    <p class="mt-4 text-xs text-texte-2">
      Comptage anonyme : un téléphone actif = au moins une ouverture ce jour-là. Une réinstallation
      compte comme une nouvelle installation.
    </p>
  `,
})
export class Statistiques implements OnInit {
  private readonly api = inject(ApiService);
  private readonly locale = inject(LOCALE_ID);
  protected readonly territoire = inject(TerritoireService);

  protected periode: Periode = '30j';
  protected regroupement: Regroupement = 'jour';
  protected ville = '';
  protected du = '';
  protected au = '';

  protected readonly stats = signal<StatistiquesUtilisateurs | null>(null);
  protected readonly charge = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly erreurDates = signal<string | null>(null);
  private derniereDemande = 0;

  protected readonly unite = computed(() => UNITE[this.stats()?.periode.regroupement ?? 'jour']);
  protected readonly aucuneOuverture = computed(
    () => this.stats()?.series.every((l) => l.actifs === 0) ?? true,
  );

  protected readonly legende = computed(() => {
    const p = this.stats()?.periode;
    if (!p) return '';
    const date = (d: string) => formatDate(d, 'd MMM y', this.locale);
    return `Installations et actifs par ${this.unite()}, du ${date(p.du)} au ${date(p.au)}`;
  });

  /** Les actifs « du jour » sont ceux du dernier jour demandé, pas forcément aujourd'hui. */
  protected readonly jourDeFin = computed(() => {
    const au = this.stats()?.periode.au;
    if (!au || au === jourUtc(new Date())) return 'aujourd’hui';
    return `le ${formatDate(au, 'd MMM y', this.locale)}`;
  });

  ngOnInit(): void {
    void this.territoire.charger();
    void this.charger();
  }

  protected periodeChoisie(): void {
    if (this.periode === 'dates') {
      // Les dates partent de la période affichée : on les ajuste au lieu de tout saisir.
      this.du = this.stats()?.periode.du ?? '';
      this.au = this.stats()?.periode.au ?? '';
      return;
    }
    this.regroupement = REGROUPEMENT_CONSEILLE[this.periode];
    void this.charger();
  }

  protected async charger(): Promise<void> {
    // Les filtres changent plus vite que l'API ne répond : seule la dernière demande s'affiche.
    const numero = ++this.derniereDemande;
    this.erreurDates.set(null);
    let du = this.du;
    let au = this.au;
    if (this.periode === 'dates') {
      if (!du || !au || du > au) {
        if (du && au) this.erreurDates.set('La date « Du » doit précéder la date « Au ».');
        this.charge.set(false);
        return;
      }
    } else {
      ({ du, au } = bornes(this.periode, new Date()));
    }

    this.charge.set(true);
    this.erreur.set(null);
    try {
      const stats = await firstValueFrom(
        this.api.get<StatistiquesUtilisateurs>('admin/statistiques/utilisateurs', {
          du,
          au,
          regroupement: this.regroupement,
          ville: this.ville,
        }),
      );
      if (numero === this.derniereDemande) this.stats.set(stats);
    } catch (e) {
      if (numero === this.derniereDemande) this.erreur.set(messageErreur(e));
    } finally {
      if (numero === this.derniereDemande) this.charge.set(false);
    }
  }

  protected pluriel(n: number, mot: string): string {
    return n > 1 ? `${mot}s` : mot;
  }
}
