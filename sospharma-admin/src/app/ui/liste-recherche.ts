import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  forwardRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { ChevronDown, LucideAngularModule, Search } from 'lucide-angular';
import { cleNom } from '../noyau/texte';

export interface OptionListe {
  id: string;
  nom: string;
  /** Précision en gris après le nom : commune, téléphone… */
  detail?: string;
}

const ATTENTE_MS = 300;
/** L'API refuse une recherche plus courte. */
const LONGUEUR_MIN = 2;
const HAUTEUR_MAX = 288;

let numero = 0;

/**
 * Champ où l'on tape pour retrouver un élément, à la place d'une longue liste déroulante. Deux usages :
 * - `options` : la liste est déjà là (villes, communes) ; la valeur est l'id, avec ngModel ;
 * - `chercher` : l'API est interrogée pendant la frappe (pharmacies) ; `(choisie)` donne l'élément, le champ se vide.
 *
 * Clavier : flèches, Entrée pour choisir, Échap pour renoncer (motif « combobox » de l'ARIA APG).
 */
@Component({
  selector: 'app-liste-recherche',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => ListeRecherche), multi: true },
  ],
  host: {
    class: 'relative block w-full',
    '(window:resize)': 'placer()',
  },
  template: `
    <input
      #champ
      type="text"
      role="combobox"
      class="champ pr-9 text-ellipsis"
      autocomplete="off"
      spellcheck="false"
      aria-autocomplete="list"
      [id]="idChamp()"
      [value]="texte() ?? affiche()"
      [placeholder]="placeholder()"
      [disabled]="inactif()"
      [attr.aria-label]="libelle()"
      [attr.aria-expanded]="ouverte()"
      [attr.aria-controls]="ouverte() ? idListe : null"
      [attr.aria-activedescendant]="
        ouverte() && visibles()[surligne()] ? idListe + '-' + surligne() : null
      "
      [attr.aria-invalid]="invalide()"
      [attr.aria-describedby]="decritPar()"
      (focus)="champ.select()"
      (click)="ouvrir()"
      (input)="taper(champ.value)"
      (keydown)="touche($event)"
      (blur)="quitter()"
    />
    <span class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-texte-2">
      <lucide-icon [img]="chercher() ? Search : ChevronDown" [size]="16" />
    </span>
    @if (ouverte()) {
      <!-- Fixe : un tableau qui défile couperait une liste en position absolue. -->
      <div
        class="fixed z-40 overflow-y-auto rounded-lg border border-filet bg-white py-1 text-left text-sm text-texte shadow-lg"
        [style.left.px]="cadre().gauche"
        [style.width.px]="cadre().largeur"
        [style.top.px]="cadre().haut"
        [style.bottom.px]="cadre().bas"
        [style.max-height.px]="cadre().hauteur"
        (mousedown)="$event.preventDefault()"
      >
        <ul role="listbox" [id]="idListe" [attr.aria-label]="libelle() ?? 'Résultats'">
          @for (o of visibles(); track o.id; let i = $index) {
            <li
              role="option"
              class="cursor-pointer px-3 py-1.5"
              [id]="idListe + '-' + i"
              [class.bg-marque-clair]="i === surligne()"
              [class.font-medium]="!chercher() && o.id === valeur()"
              [attr.aria-selected]="!chercher() && o.id === valeur()"
              (mousemove)="actif.set(i)"
              (click)="choisir(o)"
            >
              {{ o.nom }}
              @if (o.detail) {
                <span class="font-normal text-texte-2">· {{ o.detail }}</span>
              }
            </li>
          }
        </ul>
        @if (message(); as m) {
          <p class="px-3 py-1.5 text-texte-2" role="status">{{ m }}</p>
        }
      </div>
    }
  `,
})
export class ListeRecherche implements ControlValueAccessor {
  readonly options = input<readonly OptionListe[]>([]);
  /** Premier choix, de valeur vide : « Toutes les villes », « Non rattachée ». */
  readonly choixVide = input<string>();
  readonly chercher = input<(q: string) => Promise<OptionListe[]>>();
  /** Avec `chercher` : texte proposé au départ, par exemple le nom lu dans une liste. */
  readonly depart = input('');
  readonly idChamp = input(`liste-recherche-${++numero}`);
  /** À donner quand aucun <label for> ne nomme le champ. */
  readonly libelle = input<string>();
  readonly placeholder = input('Choisir…');
  readonly invalide = input<boolean>();
  readonly decritPar = input<string | null>(null);
  readonly choisie = output<OptionListe>();

  private readonly champ = viewChild.required<ElementRef<HTMLInputElement>>('champ');
  protected readonly idListe = `options-${++numero}`;
  protected readonly ChevronDown = ChevronDown;
  protected readonly Search = Search;

  protected readonly valeur = signal('');
  protected readonly inactif = signal(false);
  protected readonly ouverte = signal(false);
  protected readonly actif = signal(-1);
  /** Ce qui est en train d'être tapé ; null quand le champ montre le choix fait. */
  protected readonly texte = signal<string | null>(null);
  private readonly resultats = signal<OptionListe[]>([]);
  private readonly etat = signal<'repos' | 'cours' | 'fini' | 'echec'>('repos');
  protected readonly cadre = signal<{
    gauche: number;
    largeur: number;
    haut: number | null;
    bas: number | null;
    hauteur: number;
  }>({ gauche: 0, largeur: 0, haut: 0, bas: null, hauteur: HAUTEUR_MAX });

  private minuterie: ReturnType<typeof setTimeout> | undefined;
  private demande = 0;
  private emettre: (v: string) => void = () => undefined;
  private toucher: () => void = () => undefined;

  private readonly toutes = computed<OptionListe[]>(() => {
    const vide = this.choixVide();
    return vide === undefined ? [...this.options()] : [{ id: '', nom: vide }, ...this.options()];
  });

  protected readonly affiche = computed(() =>
    this.chercher()
      ? this.depart()
      : (this.toutes().find((o) => o.id === this.valeur())?.nom ?? ''),
  );

  protected readonly visibles = computed<OptionListe[]>(() => {
    if (this.chercher()) return this.resultats();
    const q = cleNom(this.texte() ?? '');
    if (!q) return this.toutes();
    // « Man » avant « Mankono », et les deux avant « Romankro ».
    const rang = (o: OptionListe) => {
      const nom = cleNom(o.nom);
      return nom === q ? 0 : nom.startsWith(q) ? 1 : 2;
    };
    return this.toutes()
      .filter((o) => cleNom(o.nom).includes(q))
      .sort((a, b) => rang(a) - rang(b));
  });

  /** Dès qu'on a tapé, le premier résultat est prêt pour Entrée, même si la liste est arrivée après. */
  protected readonly surligne = computed(() =>
    this.actif() < 0 && this.texte()?.trim() && this.visibles().length ? 0 : this.actif(),
  );

  protected readonly message = computed(() => {
    const q = (this.texte() ?? (this.chercher() ? this.depart() : '')).trim();
    if (this.chercher()) {
      if (q.length < LONGUEUR_MIN) return 'Tapez au moins 2 lettres.';
      if (this.etat() === 'cours') return this.resultats().length ? null : 'Recherche…';
      if (this.etat() === 'echec') return 'La recherche a échoué. Vérifiez la connexion.';
    } else if (!this.options().length) return 'La liste n’est pas encore chargée.';
    return this.visibles().length ? null : q ? `Aucun résultat pour « ${q} ».` : null;
  });

  constructor() {
    const defile = () => this.placer();
    // En capture : le défilement d'un tableau ne remonte pas jusqu'à la fenêtre.
    window.addEventListener('scroll', defile, true);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('scroll', defile, true);
      clearTimeout(this.minuterie);
      this.demande++;
    });
  }

  writeValue(v: string | null): void {
    this.valeur.set(v ?? '');
  }

  registerOnChange(f: (v: string) => void): void {
    this.emettre = f;
  }

  registerOnTouched(f: () => void): void {
    this.toucher = f;
  }

  setDisabledState(inactif: boolean): void {
    this.inactif.set(inactif);
  }

  protected ouvrir(): void {
    if (this.ouverte()) return;
    this.ouverte.set(true);
    this.placer();
    if (this.chercher()) this.lancer(this.texte() ?? this.depart(), 0);
    else this.activer(this.visibles().findIndex((o) => o.id === this.valeur()));
  }

  protected taper(texte: string): void {
    this.texte.set(texte);
    if (!this.ouverte()) {
      this.ouverte.set(true);
      this.placer();
    }
    if (this.chercher()) this.lancer(texte, ATTENTE_MS);
    else this.activer(texte.trim() && this.visibles().length ? 0 : -1);
  }

  private lancer(texte: string, attente: number): void {
    clearTimeout(this.minuterie);
    const q = texte.trim();
    const demande = ++this.demande;
    this.actif.set(-1);
    if (q.length < LONGUEUR_MIN) {
      this.resultats.set([]);
      this.etat.set('repos');
      return;
    }
    this.etat.set('cours');
    this.minuterie = setTimeout(async () => {
      let trouvees: OptionListe[] = [];
      let etat: 'fini' | 'echec' = 'fini';
      try {
        trouvees = await this.chercher()!(q);
      } catch {
        etat = 'echec';
      }
      // Seule la dernière recherche compte : une réponse lente n'écrase pas la suivante.
      if (demande !== this.demande) return;
      this.resultats.set(trouvees);
      this.etat.set(etat);
      this.actif.set(trouvees.length ? 0 : -1);
    }, attente);
  }

  protected touche(e: KeyboardEvent): void {
    const n = this.visibles().length;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        e.preventDefault();
        if (!this.ouverte()) this.ouvrir();
        else if (n) {
          const pas = e.key === 'ArrowDown' ? 1 : -1;
          const ici = this.surligne();
          this.activer(ici < 0 ? (pas > 0 ? 0 : n - 1) : (ici + pas + n) % n);
        }
        break;
      case 'Enter': {
        if (!this.ouverte()) return;
        // Liste ouverte : Entrée choisit, sans envoyer le formulaire.
        e.preventDefault();
        const o = this.visibles()[this.surligne()];
        if (o && !(this.chercher() && this.etat() === 'cours')) this.choisir(o);
        break;
      }
      case 'Escape':
        if (!this.ouverte()) return;
        e.preventDefault();
        e.stopPropagation();
        this.fermer();
        break;
    }
  }

  protected choisir(o: OptionListe): void {
    const change = !this.chercher() && o.id !== this.valeur();
    if (change) this.valeur.set(o.id);
    this.fermer();
    if (this.chercher()) {
      this.texte.set('');
      this.resultats.set([]);
      this.champ().nativeElement.value = '';
    }
    if (change) this.emettre(o.id);
    this.choisie.emit(o);
  }

  /** Un nom tapé en entier vaut un choix, un champ vidé aussi (« Toutes… ») ; un texte incomplet ne change rien. */
  protected quitter(): void {
    this.toucher();
    if (!this.ouverte()) return;
    const tape = this.texte();
    if (!this.chercher() && tape !== null) {
      const q = cleNom(tape);
      const exactes = this.toutes().filter((o) => (q ? cleNom(o.nom) === q : o.id === ''));
      if (exactes.length === 1) {
        this.choisir(exactes[0]);
        return;
      }
    }
    this.fermer();
  }

  private fermer(): void {
    clearTimeout(this.minuterie);
    this.demande++;
    this.ouverte.set(false);
    this.actif.set(-1);
    // Une recherche en cours garde son texte ; un choix dans une liste reprend son nom.
    if (this.chercher()) return;
    this.texte.set(null);
    this.champ().nativeElement.value = this.affiche();
  }

  private activer(i: number): void {
    this.actif.set(i);
    if (i < 0) return;
    requestAnimationFrame(() =>
      document.getElementById(`${this.idListe}-${i}`)?.scrollIntoView?.({ block: 'nearest' }),
    );
  }

  /** Sous le champ, ou au-dessus quand il manque de place en bas de l'écran. */
  protected placer(): void {
    if (!this.ouverte()) return;
    const r = this.champ().nativeElement.getBoundingClientRect();
    const dessous = window.innerHeight - r.bottom - 12;
    const dessus = r.top - 12;
    const enHaut = dessous < 160 && dessus > dessous;
    const largeur = Math.max(r.width, 224);
    this.cadre.set({
      gauche: Math.max(8, Math.min(r.left, window.innerWidth - largeur - 8)),
      largeur,
      haut: enHaut ? null : r.bottom + 4,
      bas: enHaut ? window.innerHeight - r.top + 4 : null,
      hauteur: Math.min(HAUTEUR_MAX, enHaut ? dessus : dessous),
    });
  }
}
