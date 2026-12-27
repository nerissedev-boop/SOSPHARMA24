import { formatDate } from '@angular/common';
import { Component, LOCALE_ID, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Download, FileUp, LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, ErreurApi, messageErreur } from '../../noyau/api.service';
import { TerritoireService } from '../../noyau/territoire.service';
import { BilanListeGardeTableur, TourListeGarde, VilleInconnue } from '../../noyau/types';
import {
  ACTIONS_IMPORT,
  ApercuImport,
  FiltreApercu,
  telechargerModele,
} from '../pharmacies/apercu-import';
import { FormulaireVille, VilleEnregistree } from '../villes/formulaire-ville';
import { ListeRecherche } from '../../ui/liste-recherche';

/** Champs du formulaire dont l'API peut renvoyer une erreur (422) : affichée sous le champ. */
type Champ = 'ville' | 'premier_jour' | 'dernier_jour' | 'fichier';
const CHAMPS: Champ[] = ['ville', 'premier_jour', 'dernier_jour', 'fichier'];

/** Une fiche reconnue n'est que complétée : « mise à jour » dirait plus que ce que l'import fait. */
const ACTIONS = {
  ...ACTIONS_IMPORT,
  mettre_a_jour: { texte: 'Reconnue, complétée', classe: 'pastille-verte' },
  inchangee: { texte: 'Reconnue', classe: 'pastille-grise' },
};

const FILTRES: { cle: FiltreApercu; texte: string }[] = [
  { cle: 'toutes', texte: 'Toutes' },
  { cle: 'a_regarder', texte: 'À regarder' },
  { cle: 'creer', texte: 'À créer' },
  { cle: 'mettre_a_jour', texte: 'Complétées' },
  { cle: 'inchangee', texte: 'Reconnues' },
];

/** Lignes mises de garde : toutes peuvent être retirées du tour. */
const DE_GARDE = ['creer', 'mettre_a_jour', 'inchangee'];

/** Choix « Plusieurs villes » : la ville n'est pas envoyée, l'API la lit dans la colonne commune de chaque ligne. */
export const PLUSIEURS_VILLES = 'plusieurs';

function jourIso(d: Date): string {
  const deux = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

/** Le tour de garde va du samedi au vendredi : celui qui commence ce samedi, ou aujourd'hui si on est samedi. */
export function semaineDeGarde(aujourdhui: Date): { premierJour: string; dernierJour: string } {
  const a = aujourdhui.getFullYear();
  const m = aujourdhui.getMonth();
  const samedi = aujourdhui.getDate() + ((6 - aujourdhui.getDay() + 7) % 7);
  return {
    premierJour: jourIso(new Date(a, m, samedi)),
    dernierJour: jourIso(new Date(a, m, samedi + 6)),
  };
}

const MOIS = [
  'janvier',
  'fevrier',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'aout',
  'septembre',
  'octobre',
  'novembre',
  'decembre',
];

/**
 * Période écrite dans le nom du fichier : « pharmacies_interieur_12-18_decembre_2026.csv », « garde du 26 au
 * 1 janvier » (le premier jour est alors dans le mois d'avant) ou « 26-decembre_01-janvier_2027 ».
 * Le 14 déc. 2026, la liste du 12 au 18 a été importée sur la semaine proposée par défaut (19 au 25) : ce nom
 * sert désormais à remplir les dates et à prévenir quand elles ne lui correspondent pas.
 */
export function periodeDuNom(
  nom: string,
  aujourdhui: Date,
): { premierJour: string; dernierJour: string } | null {
  const simple = nom
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const mois = `(${MOIS.join('|')})`;
  const annee = '(?:[\\s_-]*(\\d{4}))?';
  const deuxMois = new RegExp(
    `(?<!\\d)(\\d{1,2})(?:er)?[\\s_-]*${mois}${annee}[\\s_-]*(?:au|a)?[\\s_-]*(\\d{1,2})(?:er)?[\\s_-]*${mois}${annee}`,
  ).exec(simple);
  if (deuxMois) {
    const [, j1, m1, a1, j2, m2, a2] = deuxMois;
    const debut = MOIS.indexOf(m1);
    const fin = MOIS.indexOf(m2);
    const an = a2 ? Number(a2) : a1 ? Number(a1) + (debut > fin ? 1 : 0) : null;
    return periode(Number(j1), debut, Number(j2), fin, an, aujourdhui);
  }

  const unMois = new RegExp(
    `(\\d{1,2})(?:er)?\\s*(?:-|_|au|a)\\s*(\\d{1,2})(?:er)?[\\s_-]*${mois}${annee}`,
  ).exec(simple);
  if (!unMois) return null;
  const [, j1, j2, m, an] = unMois;
  const fin = MOIS.indexOf(m);
  const debut = Number(j1) > Number(j2) ? (fin + 11) % 12 : fin;
  return periode(Number(j1), debut, Number(j2), fin, an ? Number(an) : null, aujourdhui);
}

/** `annee` est celle du dernier jour ; sans elle, on prend la période la plus proche d'aujourd'hui. */
function periode(
  j1: number,
  m1: number,
  j2: number,
  m2: number,
  annee: number | null,
  aujourdhui: Date,
): { premierJour: string; dernierJour: string } | null {
  const ici = aujourdhui.getFullYear();
  const ecart = (a: number) => Math.abs(new Date(a, m2, j2).getTime() - aujourdhui.getTime());
  const a = annee ?? [ici, ici - 1, ici + 1].sort((x, y) => ecart(x) - ecart(y))[0];
  const dernier = new Date(a, m2, j2);
  const premier = new Date(m1 > m2 ? a - 1 : a, m1, j1);
  // Un jour qui n'existe pas (31 avril) déborde sur le mois suivant : on n'invente pas de date.
  if (dernier.getDate() !== j2 || premier.getDate() !== j1) return null;
  return { premierJour: jourIso(premier), dernierJour: jourIso(dernier) };
}

interface ResultatPublication {
  ville: string;
  tour: string;
  etat: 'publie' | 'refuse' | 'deja_publie';
  message: string;
}

function pluriel(n: number, un: string, plusieurs: string): string {
  return `${n} ${n > 1 ? plusieurs : un}`;
}

function memes(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  return a.size === b.size && [...a].every((n) => b.has(n));
}

/**
 * Liste de garde de la semaine en tableur, au format de l'import des pharmacies : simuler, retirer des lignes,
 * puis importer le brouillon du tour de la ville. Admin seulement (le fichier peut créer des fiches).
 */
@Component({
  selector: 'app-import-liste-tableur',
  imports: [
    FormsModule,
    RouterLink,
    LucideAngularModule,
    ApercuImport,
    FormulaireVille,
    ListeRecherche,
  ],
  template: `
    <p class="mt-4 max-w-3xl text-sm text-texte-2">
      Le fichier de la semaine, au format de l’import des pharmacies. Chaque pharmacie reconnue est
      mise de garde&nbsp;; sa fiche reçoit seulement ce qui lui manque (numéros, adresse, commune).
      Une pharmacie inconnue est créée. La colonne h24 est ignorée.
    </p>

    <div class="carte mt-4 space-y-4">
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label class="etiquette" for="tableur-ville">Ville</label>
          <app-liste-recherche
            idChamp="tableur-ville"
            name="ville"
            [options]="choixVilles()"
            [(ngModel)]="ville"
            (ngModelChange)="oublierApercu('ville')"
            [invalide]="!!erreursChamps()['ville']"
            [decritPar]="erreursChamps()['ville'] ? 'erreur-ville' : null"
          />
          @if (erreursChamps()['ville']; as e) {
            <p id="erreur-ville" class="mt-1 text-xs text-alerte-texte">{{ e }}</p>
          } @else if (ville === plusieurs) {
            <p class="mt-1 text-xs text-texte-2">
              Liste de l’intérieur&nbsp;: la colonne commune donne la ville de chaque pharmacie.
            </p>
          }
        </div>
        <div>
          <label class="etiquette" for="tableur-premier-jour">Premier jour</label>
          <input
            id="tableur-premier-jour"
            name="premier_jour"
            type="date"
            class="champ tabular-nums"
            [(ngModel)]="premierJour"
            (ngModelChange)="oublierApercu('premier_jour')"
            [attr.aria-invalid]="!!erreursChamps()['premier_jour']"
            [attr.aria-describedby]="
              erreursChamps()['premier_jour'] ? 'erreur-premier-jour' : 'aide-periode'
            "
          />
          @if (erreursChamps()['premier_jour']; as e) {
            <p id="erreur-premier-jour" class="mt-1 text-xs text-alerte-texte">{{ e }}</p>
          }
        </div>
        <div>
          <label class="etiquette" for="tableur-dernier-jour">Dernier jour</label>
          <input
            id="tableur-dernier-jour"
            name="dernier_jour"
            type="date"
            class="champ tabular-nums"
            [(ngModel)]="dernierJour"
            (ngModelChange)="oublierApercu('dernier_jour')"
            [attr.aria-invalid]="!!erreursChamps()['dernier_jour']"
            [attr.aria-describedby]="
              erreursChamps()['dernier_jour'] ? 'erreur-dernier-jour' : 'aide-periode'
            "
          />
          @if (erreursChamps()['dernier_jour']; as e) {
            <p id="erreur-dernier-jour" class="mt-1 text-xs text-alerte-texte">{{ e }}</p>
          }
        </div>
        <div>
          <span class="etiquette">Fichier CSV</span>
          <label
            class="bouton-secondaire w-full cursor-pointer has-focus-visible:ring-2 has-focus-visible:ring-marque"
          >
            <lucide-icon [img]="FileUp" [size]="16" />
            <span class="truncate">{{ fichier()?.name ?? 'Choisir un fichier…' }}</span>
            <input
              type="file"
              name="fichier"
              accept=".csv,text/csv,text/plain"
              class="sr-only"
              [attr.aria-invalid]="!!erreursChamps()['fichier']"
              [attr.aria-describedby]="erreursChamps()['fichier'] ? 'erreur-fichier' : null"
              (change)="choisir($event)"
            />
          </label>
          @if (erreursChamps()['fichier']; as e) {
            <p id="erreur-fichier" class="mt-1 text-xs text-alerte-texte">{{ e }}</p>
          }
        </div>
      </div>
      <p id="aide-periode" class="text-xs text-texte-2">
        Le tour va du premier jour 08:00 au lendemain du dernier jour 08:00. Colonnes du
        fichier&nbsp;: celles de l’import des pharmacies, avec le même modèle.
        <button
          type="button"
          class="ml-1 inline-flex items-center gap-1 text-marque hover:underline"
          (click)="telechargerModele()"
        >
          <lucide-icon [img]="Download" [size]="12" /> Télécharger le modèle
        </button>
      </p>
      @if (ecartAvecNom(); as nom) {
        <p class="text-sm font-medium text-ocre" role="status">
          Le nom du fichier indique {{ nom }}. Vérifiez le premier et le dernier jour.
        </p>
      } @else if (datesDuNom()) {
        <p class="text-sm text-texte-2">Dates reprises du nom du fichier.</p>
      }
      @if (periodeTerminee()) {
        <p class="text-sm font-medium text-ocre" role="status">
          Cette période est déjà terminée&nbsp;: l’app n’affichera jamais ce tour comme en cours.
        </p>
      }
      <div>
        <button
          type="button"
          class="bouton-principal"
          [disabled]="!pret() || envoi()"
          (click)="envoyer(true)"
        >
          {{ envoi() && !bilan() ? 'Lecture…' : 'Simuler' }}
        </button>
      </div>
      @if (erreur()) {
        <p class="erreur" role="alert">{{ erreur() }}</p>
      }
    </div>

    @if (bilan(); as b) {
      @if (b.simulation && (b.villes_inconnues?.length || corrections().length)) {
        <section class="carte mt-5" aria-labelledby="titre-villes-inconnues">
          <h2 id="titre-villes-inconnues">
            {{
              b.villes_inconnues?.length
                ? compte(b.villes_inconnues!.length, 'ville inconnue', 'villes inconnues')
                : 'Toutes les villes sont reconnues'
            }}
          </h2>
          @if (b.villes_inconnues?.length) {
            <p class="mt-1 text-sm text-texte-2">
              Leurs pharmacies ne seront pas importées tant que la ville n’existe pas.
            </p>
          }
          <ul class="mt-2 divide-y divide-filet text-sm">
            @for (v of b.villes_inconnues ?? []; track v.nom) {
              <li class="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
                <span class="mr-auto">
                  <strong>{{ v.nom }}</strong>
                  <span class="text-texte-2 tabular-nums">
                    · {{ compte(v.lignes, 'pharmacie', 'pharmacies') }}</span
                  >
                  @if (v.suggestion) {
                    <span class="block text-ocre">Vouliez-vous dire {{ v.suggestion }}&nbsp;?</span>
                  }
                </span>
                @if (v.suggestion; as s) {
                  <button
                    type="button"
                    class="bouton-secondaire"
                    [disabled]="envoi()"
                    (click)="corriger(v, s)"
                  >
                    Remplacer par {{ s }}
                  </button>
                }
                <button
                  type="button"
                  class="bouton-secondaire"
                  [attr.aria-label]="'Créer la ville ' + v.nom"
                  [disabled]="envoi()"
                  (click)="creerVille(v)"
                >
                  Créer la ville
                </button>
              </li>
            }
            @for (c of corrections(); track c.de) {
              <li class="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
                <span class="mr-auto">«&nbsp;{{ c.de }}&nbsp;» est lu comme {{ c.par }}.</span>
                <button
                  type="button"
                  class="text-marque-fonce hover:underline"
                  [attr.aria-label]="'Annuler le remplacement de ' + c.de"
                  [disabled]="envoi()"
                  (click)="annulerCorrection(c.de)"
                >
                  Annuler
                </button>
              </li>
            }
          </ul>
        </section>
      }
      @if (villeCreee(); as nom) {
        <p class="succes mt-4" role="status">
          {{ nom }} est créée, annoncée «&nbsp;bientôt&nbsp;». Ouvrez-la dans l’écran Villes après
          l’import.
        </p>
      }
      <div class="carte mt-5">
        <app-apercu-import
          [bilan]="b"
          [retirees]="retirees()"
          [actions]="actions"
          [filtres]="filtres"
          [retirables]="deGarde"
          [(filtre)]="filtre"
          (basculer)="basculer($event)"
        >
          <h2>
            {{ b.simulation ? 'Simulation : rien n’est encore enregistré' : 'Brouillon importé' }}
          </h2>
          @if (b.tours.length > 1) {
            <p class="mt-1 text-sm" aria-live="polite">{{ phrasePeriode() }}</p>
            <ul class="mt-1 text-sm tabular-nums">
              @for (t of b.tours; track t.ville) {
                <li
                  [class.text-ocre]="t.etat === 'deja_publie'"
                  [class.font-medium]="t.etat === 'deja_publie'"
                >
                  {{ phraseVille(t) }}
                </li>
              }
            </ul>
          } @else {
            <p
              class="mt-1 text-sm"
              [class.text-ocre]="b.tours[0]?.etat === 'deja_publie'"
              [class.font-medium]="b.tours[0]?.etat === 'deja_publie'"
              aria-live="polite"
            >
              {{ phraseTour() }}
            </p>
          }
          <p class="mt-1 text-sm tabular-nums">
            <span class="text-marque-fonce"
              >{{ b.creees }}
              {{ b.simulation ? 'à créer' : b.creees > 1 ? 'créées' : 'créée' }}</span
            >
            · {{ compte(b.mises_a_jour + b.inchangees, 'reconnue', 'reconnues') }} ·
            <span [class.text-ocre]="b.ambigues > 0">{{
              compte(b.ambigues, 'ambiguë', 'ambiguës')
            }}</span>
            ·
            <span [class.text-ocre]="b.erreurs > 0">{{
              compte(b.erreurs, 'erreur', 'erreurs')
            }}</span>
            @if (b.retirees) {
              · {{ compte(b.retirees, 'retirée', 'retirées') }}
            }
          </p>
        </app-apercu-import>

        @if (b.simulation) {
          <div class="mt-4 flex flex-wrap items-center gap-3 border-t border-filet pt-4">
            @if (aJour()) {
              <button
                type="button"
                class="bouton-principal"
                [disabled]="envoi()"
                (click)="envoyer(false)"
              >
                Importer en brouillon
              </button>
            } @else {
              <button
                type="button"
                class="bouton-principal"
                [disabled]="envoi()"
                (click)="envoyer(true)"
              >
                Simuler à nouveau
              </button>
              <span class="text-sm text-texte-2"
                >Vous avez retiré ou remis des lignes. Simulez à nouveau pour voir le tour à jour
                avant de l’importer.</span
              >
            }
            @if (aJour() && b.ambigues + b.erreurs > 0) {
              <span class="text-sm text-texte-2"
                >Les lignes ambiguës ou en erreur ne seront pas de garde. Corrigez le fichier
                (colonne id pour une ambiguë) et simulez à nouveau.</span
              >
            }
          </div>
        } @else if (b.tours.length === 1 && b.tours[0].tour) {
          @let t = b.tours[0];
          <div class="mt-4 flex flex-wrap items-center gap-3 border-t border-filet pt-4">
            <a [routerLink]="['/gardes', t.tour]" class="bouton-principal">
              {{
                t.etat === 'deja_publie' ? 'Ouvrir le tour publié' : 'Contrôler et publier le tour'
              }}
            </a>
            @if (t.etat !== 'deja_publie') {
              <span class="text-sm text-texte-2"
                >Rien n’est visible dans l’app avant la publication.</span
              >
            }
          </div>
        } @else if (b.tours.length > 1) {
          <div class="mt-4 border-t border-filet pt-4">
            @if (publications().length === 0) {
              <div class="flex flex-wrap items-center gap-3">
                @if (aPublier().length > 0) {
                  <button
                    type="button"
                    class="bouton-principal"
                    [disabled]="publicationEnCours()"
                    (click)="publierTout()"
                  >
                    {{
                      publicationEnCours()
                        ? 'Publication…'
                        : 'Publier les ' + compte(aPublier().length, 'tour', 'tours')
                    }}
                  </button>
                }
                <span class="text-sm text-texte-2"
                  >Rien n’est visible dans l’app avant la publication. Chaque tour est contrôlé
                  avant d’être publié&nbsp;; un tour en erreur reste en brouillon.</span
                >
              </div>
              <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                @for (t of b.tours; track t.ville) {
                  @if (t.tour) {
                    <li>
                      <a [routerLink]="['/gardes', t.tour]" class="text-marque hover:underline">
                        {{ t.ville }}{{ t.etat === 'deja_publie' ? ' (déjà publié)' : '' }}
                      </a>
                    </li>
                  }
                }
              </ul>
            } @else {
              <p class="text-sm font-medium tabular-nums" aria-live="polite">
                {{ bilanPublication() }}
              </p>
              <ul class="mt-2 space-y-1 text-sm">
                @for (r of publications(); track r.ville) {
                  <li [class.text-ocre]="r.etat === 'refuse'">
                    <a [routerLink]="['/gardes', r.tour]" class="font-medium hover:underline">{{
                      r.ville
                    }}</a>
                    : {{ r.message }}
                  </li>
                }
              </ul>
            }
          </div>
        }
      </div>
    }

    <app-formulaire-ville (enregistree)="villeEnregistree($event)" />
  `,
})
export class ImportListeTableur implements OnInit {
  private readonly api = inject(ApiService);
  private readonly locale = inject(LOCALE_ID);
  protected readonly territoire = inject(TerritoireService);

  private readonly formulaireVille = viewChild.required(FormulaireVille);

  protected ville = '';
  protected premierJour = semaineDeGarde(new Date()).premierJour;
  protected dernierJour = semaineDeGarde(new Date()).dernierJour;
  protected readonly fichier = signal<File | null>(null);
  /** Période lue dans le nom du fichier choisi, s'il en donne une. */
  private readonly periodeFichier = signal<{ premierJour: string; dernierJour: string } | null>(
    null,
  );
  protected readonly datesDuNom = signal(false);
  protected readonly bilan = signal<BilanListeGardeTableur | null>(null);
  protected readonly filtre = signal<FiltreApercu>('toutes');
  protected readonly envoi = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly erreursChamps = signal<Partial<Record<Champ, string>>>({});
  /** Résultat de « Publier les N tours », ville par ville, dans l'ordre de l'import. */
  protected readonly publications = signal<ResultatPublication[]>([]);
  protected readonly publicationEnCours = signal(false);
  /** Brouillons créés ou remplacés par l'import : ceux que le bouton publie. */
  protected readonly aPublier = computed(() =>
    (this.bilan()?.tours ?? []).filter((t) => !!t.tour && t.etat !== 'deja_publie'),
  );
  protected readonly bilanPublication = computed(() => {
    const r = this.publications();
    const publies = r.filter((x) => x.etat === 'publie').length;
    const refuses = r.filter((x) => x.etat === 'refuse').length;
    const deja = r.filter((x) => x.etat === 'deja_publie').length;
    return (
      [
        pluriel(publies, 'tour publié', 'tours publiés'),
        ...(refuses ? [pluriel(refuses, 'resté en brouillon', 'restés en brouillon')] : []),
        ...(deja ? [pluriel(deja, 'déjà publié', 'déjà publiés')] : []),
      ].join(' · ') + (refuses ? '. Ouvrez chaque tour en ocre pour le corriger.' : '.')
    );
  });
  protected readonly retirees = signal<ReadonlySet<number>>(new Set());
  /** Lignes retirées à la dernière simulation : on n'importe que le tour que l'aperçu a montré. */
  private readonly retireesSimulees = signal<ReadonlySet<number>>(new Set());
  protected readonly aJour = computed(() => memes(this.retirees(), this.retireesSimulees()));

  /** Noms mal écrits dans le fichier, remplacés à la lecture : le fichier ne change pas. */
  protected readonly corrections = signal<{ de: string; par: string }[]>([]);
  private nomACreer = '';
  protected readonly villeCreee = signal<string | null>(null);

  protected readonly actions = ACTIONS;
  protected readonly filtres = FILTRES;
  protected readonly deGarde = DE_GARDE;
  protected readonly plusieurs = PLUSIEURS_VILLES;
  protected readonly choixVilles = computed(() => [
    { id: PLUSIEURS_VILLES, nom: 'Plusieurs villes' },
    ...this.territoire.villes(),
  ]);
  protected readonly telechargerModele = telechargerModele;
  protected readonly FileUp = FileUp;
  protected readonly Download = Download;

  protected readonly phraseTour = computed(() => {
    const b = this.bilan();
    if (!b) return '';
    const t = b.tours[0];
    if (!t) return 'Aucune pharmacie retenue : aucun brouillon ne sera créé.';
    if (t.etat === 'deja_publie')
      return 'Le tour de cette période est déjà publié : il ne sera pas modifié.';
    const periode = `du ${this.date(t.debut)} au ${this.date(t.fin)} : ${pluriel(t.gardes, 'pharmacie', 'pharmacies')} de garde.`;
    if (t.etat === 'remplace')
      return b.simulation
        ? `Brouillon actuel à remplacer pour ${t.ville}, ${periode}`
        : `Brouillon remplacé pour ${t.ville}, ${periode}`;
    return b.simulation
      ? `Brouillon à créer pour ${t.ville}, ${periode}`
      : `Brouillon créé pour ${t.ville}, ${periode}`;
  });

  /** Plusieurs villes : la période (la même pour toutes) en tête, puis une ligne par ville. */
  protected readonly phrasePeriode = computed(() => {
    const b = this.bilan();
    const t = b?.tours[0];
    if (!b || !t) return '';
    const villes = pluriel(b.tours.length, 'ville', 'villes');
    return `${b.simulation ? 'Brouillons à créer ou remplacer' : 'Brouillons importés'} du ${this.date(t.debut)} au ${this.date(t.fin)}, ${villes} :`;
  });

  protected phraseVille(t: TourListeGarde): string {
    const gardes = pluriel(t.gardes, 'pharmacie', 'pharmacies');
    switch (t.etat) {
      case 'deja_publie':
        return `${t.ville} : tour déjà publié, non modifié.`;
      case 'remplace':
        return `${t.ville} : ${gardes}, ${this.bilan()?.simulation ? 'remplace' : 'a remplacé'} le brouillon actuel.`;
      default:
        return `${t.ville} : ${gardes}.`;
    }
  }

  ngOnInit(): void {
    void this.territoire.charger().then(() => {
      if (!this.ville && this.territoire.villes().length === 1) {
        this.ville = this.territoire.villes()[0].id;
      }
    });
  }

  protected compte(n: number, un: string, plusieurs: string): string {
    return pluriel(n, un, plusieurs);
  }

  protected pret(): boolean {
    return !!this.ville && !!this.premierJour && !!this.dernierJour && !!this.fichier();
  }

  /** Ville, dates ou fichier changés : l'aperçu ne correspond plus, il faut simuler à nouveau. */
  protected oublierApercu(champ: Champ): void {
    this.bilan.set(null);
    this.villeCreee.set(null);
    this.publications.set([]);
    this.retirees.set(new Set());
    this.retireesSimulees.set(new Set());
    this.erreursChamps.update(({ [champ]: _, ...autres }) => autres);
  }

  protected choisir(evenement: Event): void {
    const entree = evenement.target as HTMLInputElement;
    const fichier = entree.files?.[0] ?? null;
    this.fichier.set(fichier);
    this.corrections.set([]);
    entree.value = '';
    this.oublierApercu('fichier');

    const periode = fichier ? periodeDuNom(fichier.name, new Date()) : null;
    this.periodeFichier.set(periode);
    this.datesDuNom.set(!!periode);
    if (periode) {
      this.premierJour = periode.premierJour;
      this.dernierJour = periode.dernierJour;
      this.oublierApercu('premier_jour');
      this.oublierApercu('dernier_jour');
    }
  }

  /** Les dates ne correspondent plus à celles du nom du fichier : la période du nom, en clair. */
  protected ecartAvecNom(): string | null {
    const p = this.periodeFichier();
    if (!p || (p.premierJour === this.premierJour && p.dernierJour === this.dernierJour))
      return null;
    return `du ${this.jour(p.premierJour)} au ${this.jour(p.dernierJour)}`;
  }

  protected periodeTerminee(): boolean {
    return !!this.dernierJour && this.dernierJour < jourIso(new Date());
  }

  private jour(iso: string): string {
    return formatDate(iso, 'EEEE d MMMM', this.locale);
  }

  protected creerVille(v: VilleInconnue): void {
    this.nomACreer = v.nom;
    this.formulaireVille().creer(v.nom);
  }

  /** Le nom enregistré peut différer de celui du fichier (accents, faute) : on relie alors les deux. */
  protected async villeEnregistree({ ville }: VilleEnregistree): Promise<void> {
    const de = this.nomACreer;
    if (de && de !== ville.nom)
      this.corrections.update((c) => [...c.filter((x) => x.de !== de), { de, par: ville.nom }]);
    this.villeCreee.set(ville.nom);
    await Promise.all([this.territoire.charger(), this.envoyer(true)]);
  }

  protected async corriger(v: VilleInconnue, par: string): Promise<void> {
    this.corrections.update((c) => [...c, { de: v.nom, par }]);
    await this.envoyer(true);
  }

  protected async annulerCorrection(de: string): Promise<void> {
    this.corrections.update((c) => c.filter((x) => x.de !== de));
    await this.envoyer(true);
  }

  protected basculer(ligne: number): void {
    this.retirees.update((avant) => {
      const apres = new Set(avant);
      if (!apres.delete(ligne)) apres.add(ligne);
      return apres;
    });
  }

  private date(iso: string): string {
    return formatDate(iso, 'EEE d MMM HH:mm', this.locale);
  }

  /**
   * Publie l'un après l'autre les brouillons de l'import (route de publication de chaque tour,
   * qui le contrôle d'abord). Un tour refusé n'arrête pas les autres ; il reste en brouillon.
   */
  protected async publierTout(): Promise<void> {
    const tours = this.aPublier();
    const premier = tours[0];
    if (!premier) return;
    const periode = `du ${this.date(premier.debut)} au ${this.date(premier.fin)}`;
    if (
      !confirm(
        `Publier les ${pluriel(tours.length, 'tour', 'tours')} ${periode} ? L’app les affichera aussitôt.`,
      )
    )
      return;

    this.publicationEnCours.set(true);
    const resultats: ResultatPublication[] = [];
    for (const t of tours) {
      try {
        await firstValueFrom(this.api.post(`admin/tours-garde/${t.tour}/publier`));
        resultats.push({ ville: t.ville, tour: t.tour!, etat: 'publie', message: 'publié.' });
      } catch (e) {
        // Même code (CONFLICT) qu'un chevauchement : seul le message dit « déjà publié ».
        const deja = e instanceof ErreurApi && e.message === 'Ce tour est déjà publié.';
        resultats.push({
          ville: t.ville,
          tour: t.tour!,
          etat: deja ? 'deja_publie' : 'refuse',
          message: deja ? 'déjà publié, non modifié.' : `resté en brouillon. ${messageErreur(e)}`,
        });
      }
    }
    // Déjà publiés avant l'import : rappelés à la fin, pour que la liste couvre toutes les villes.
    for (const t of this.bilan()?.tours ?? []) {
      if (t.tour && t.etat === 'deja_publie') {
        resultats.push({
          ville: t.ville,
          tour: t.tour,
          etat: 'deja_publie',
          message: 'déjà publié, non modifié.',
        });
      }
    }
    this.publications.set(resultats);
    this.publicationEnCours.set(false);
  }

  protected async envoyer(simulation: boolean): Promise<void> {
    const fichier = this.fichier();
    if (!fichier || !this.pret()) return;
    const periode = `du ${this.jour(this.premierJour)} au ${this.jour(this.dernierJour)}`;
    if (
      !simulation &&
      !confirm(
        `Importer le brouillon du tour ${periode} et créer les fiches nouvelles ?` +
          (this.periodeTerminee() ? '\n\nAttention : cette période est déjà terminée.' : ''),
      )
    )
      return;

    const formulaire = new FormData();
    formulaire.append('fichier', fichier);
    if (this.ville !== PLUSIEURS_VILLES) formulaire.append('ville', this.ville);
    else
      this.corrections().forEach(({ de, par }, i) => {
        formulaire.append(`remplacer_villes[${i}][de]`, de);
        formulaire.append(`remplacer_villes[${i}][par]`, par);
      });
    formulaire.append('premier_jour', this.premierJour);
    formulaire.append('dernier_jour', this.dernierJour);
    formulaire.append('simulation', simulation ? '1' : '0');
    const retirees = this.retirees();
    for (const n of retirees) formulaire.append('exclure[]', String(n));

    this.envoi.set(true);
    this.erreur.set(null);
    this.erreursChamps.set({});
    try {
      const b = await firstValueFrom(
        this.api.post<BilanListeGardeTableur>('admin/listes-garde/import', formulaire),
      );
      this.bilan.set(b);
      this.retireesSimulees.set(retirees);
      if (simulation) this.filtre.set(b.ambigues + b.erreurs > 0 ? 'a_regarder' : 'toutes');
    } catch (e) {
      this.afficherErreur(e);
    } finally {
      this.envoi.set(false);
    }
  }

  /** 422 : chaque erreur sous son champ ; le reste (lignes exclues, autre cause) en message général. */
  private afficherErreur(e: unknown): void {
    if (!(e instanceof ErreurApi) || e.statut !== 422) {
      this.erreur.set(messageErreur(e));
      return;
    }
    const parChamp: Partial<Record<Champ, string>> = {};
    const autres: string[] = [];
    for (const [cle, messages] of Object.entries(e.details)) {
      if ((CHAMPS as string[]).includes(cle)) parChamp[cle as Champ] = messages[0];
      else if (messages[0]) autres.push(messages[0]);
    }
    this.erreursChamps.set(parChamp);
    if (autres.length) this.erreur.set(autres.join(' '));
    else if (!Object.keys(parChamp).length) this.erreur.set(e.message);
  }
}
