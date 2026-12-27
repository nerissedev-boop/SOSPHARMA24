import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ErreurApi, messageErreur } from '../../noyau/api.service';
import { TerritoireService } from '../../noyau/territoire.service';
import { cleNom } from '../../noyau/texte';
import { VilleAdmin, VilleCatalogue } from '../../noyau/types';

/** Seule la Côte d'Ivoire est configurée pour l'instant. */
const PAYS = 'CI';

type ChampVille = 'nom' | 'latitude' | 'longitude';
const CHAMPS: ChampVille[] = ['nom', 'latitude', 'longitude'];

export interface VilleEnregistree {
  ville: Partial<VilleAdmin> & { id: string; nom: string };
  creation: boolean;
}

/** « 5,6328 » ou « 5.6328 » ; null si ce n'est pas un nombre. */
function nombre(texte: string): number | null {
  const propre = texte.trim().replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(propre) ? Number(propre) : null;
}

/** Position copiée d'un seul tenant depuis une carte : « 5.6328, -4.0856 ». */
function paire(texte: string): [string, string] | null {
  const m = /^\s*(-?\d+\.\d+)\s*[,;\s]\s*(-?\d+\.\d+)\s*$/.exec(texte);
  return m ? [m[1], m[2]] : null;
}

/**
 * Ajouter ou modifier une ville, depuis l'écran Villes ou l'import d'une liste de garde.
 * Le centre d'une ville connue se remplit tout seul : personne ne connaît une latitude par cœur.
 */
@Component({
  selector: 'app-formulaire-ville',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    <dialog
      #dialogue
      aria-labelledby="titre-ville"
      class="m-auto w-full max-w-md rounded-xl bg-white p-5 text-texte backdrop:bg-voile/55"
      (close)="ouvert.set(false)"
      (cancel)="envoi() && $event.preventDefault()"
    >
      @if (ouvert()) {
        <form (submit)="$event.preventDefault(); enregistrer()">
          <h2 id="titre-ville">
            {{ modifiee() ? 'Modifier ' + modifiee()!.nom : 'Ajouter une ville' }}
          </h2>
          @if (!modifiee()) {
            <p class="mt-1 text-sm text-texte-2">
              Elle sera annoncée «&nbsp;bientôt&nbsp;» dans l’app. Vous l’ouvrirez quand ses
              pharmacies seront prêtes.
            </p>
          }

          <div class="mt-4">
            <label class="etiquette" for="ville-nom">Nom</label>
            <input
              id="ville-nom"
              name="nom"
              class="champ"
              list="villes-connues"
              maxlength="100"
              autocomplete="off"
              autofocus
              [ngModel]="nom()"
              (ngModelChange)="changerNom($event)"
              [attr.aria-invalid]="!!erreurs().nom"
              [attr.aria-describedby]="erreurs().nom ? 'erreur-ville-nom' : null"
            />
            <datalist id="villes-connues">
              @for (v of catalogue(); track v.nom) {
                <option [value]="v.nom"></option>
              }
            </datalist>
            @if (erreurs().nom; as e) {
              <p id="erreur-ville-nom" class="mt-1 text-xs text-alerte-texte">{{ e }}</p>
            }
          </div>

          <div class="mt-4 grid grid-cols-2 gap-3">
            <div>
              <label class="etiquette" for="ville-latitude">Latitude</label>
              <input
                id="ville-latitude"
                name="latitude"
                class="champ tabular-nums"
                autocomplete="off"
                [ngModel]="latitude()"
                (ngModelChange)="changerPosition('latitude', $event)"
                [attr.aria-invalid]="!!erreurs().latitude"
                [attr.aria-describedby]="
                  erreurs().latitude ? 'erreur-ville-latitude' : 'aide-position'
                "
              />
            </div>
            <div>
              <label class="etiquette" for="ville-longitude">Longitude</label>
              <input
                id="ville-longitude"
                name="longitude"
                class="champ tabular-nums"
                autocomplete="off"
                [ngModel]="longitude()"
                (ngModelChange)="changerPosition('longitude', $event)"
                [attr.aria-invalid]="!!erreurs().longitude"
                [attr.aria-describedby]="
                  erreurs().longitude ? 'erreur-ville-longitude' : 'aide-position'
                "
              />
            </div>
          </div>
          @if (erreurs().latitude; as e) {
            <p id="erreur-ville-latitude" class="mt-1 text-xs text-alerte-texte">{{ e }}</p>
          }
          @if (erreurs().longitude; as e) {
            <p id="erreur-ville-longitude" class="mt-1 text-xs text-alerte-texte">{{ e }}</p>
          }
          <p id="aide-position" class="mt-1 text-xs text-texte-2" aria-live="polite">
            @if (positionDuCatalogue()) {
              Centre rempli d’après OpenStreetMap.
            } @else if (catalogueEnCours()) {
              Recherche des villes connues…
            } @else {
              Le centre de la ville. Vous pouvez coller ici la position copiée dans Google Maps.
            }
            @if (lienCarte(); as lien) {
              <a [href]="lien" target="_blank" rel="noopener" class="text-marque hover:underline"
                >Vérifier sur la carte</a
              >
            }
          </p>

          @if (erreur()) {
            <p class="erreur mt-3" role="alert">{{ erreur() }}</p>
          }
          <div class="mt-5 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              class="bouton-secondaire"
              [disabled]="envoi()"
              (click)="dialogue.close()"
            >
              Annuler
            </button>
            <button type="submit" class="bouton-principal" [disabled]="envoi()">
              {{
                envoi()
                  ? 'Enregistrement…'
                  : modifiee()
                    ? 'Enregistrer les changements'
                    : 'Créer la ville'
              }}
            </button>
          </div>
        </form>
      }
    </dialog>
  `,
})
export class FormulaireVille {
  private readonly territoire = inject(TerritoireService);
  private readonly injector = inject(Injector);
  private readonly dialogue = viewChild.required<ElementRef<HTMLDialogElement>>('dialogue');

  readonly enregistree = output<VilleEnregistree>();

  protected readonly ouvert = signal(false);
  protected readonly modifiee = signal<VilleAdmin | null>(null);
  protected readonly catalogue = signal<VilleCatalogue[]>([]);
  protected readonly nom = signal('');
  protected readonly latitude = signal('');
  protected readonly longitude = signal('');
  protected readonly catalogueEnCours = signal(false);
  protected readonly positionDuCatalogue = signal(false);
  protected readonly erreurs = signal<Partial<Record<ChampVille, string>>>({});
  protected readonly erreur = signal<string | null>(null);
  protected readonly envoi = signal(false);

  protected readonly lienCarte = computed(() => {
    const lat = nombre(this.latitude());
    const lng = nombre(this.longitude());
    return lat === null || lng === null ? null : `https://www.google.com/maps?q=${lat},${lng}`;
  });

  /** `nom` : celui lu dans un fichier d'import, à compléter. */
  creer(nom = ''): void {
    this.ouvrir(null, nom, '', '');
    this.completerPosition();
    // Sans le catalogue, le formulaire marche encore : il faut seulement saisir la position.
    this.catalogueEnCours.set(true);
    this.territoire.catalogue(PAYS).then(
      (villes) => {
        this.catalogueEnCours.set(false);
        this.catalogue.set(villes);
        this.completerPosition();
      },
      () => {
        this.catalogueEnCours.set(false);
        this.catalogue.set([]);
      },
    );
  }

  modifier(ville: VilleAdmin): void {
    this.catalogue.set([]);
    this.ouvrir(ville, ville.nom, String(ville.centre.lat), String(ville.centre.lng));
  }

  private ouvrir(ville: VilleAdmin | null, nom: string, lat: string, lng: string): void {
    this.modifiee.set(ville);
    this.nom.set(nom);
    this.latitude.set(lat);
    this.longitude.set(lng);
    this.positionDuCatalogue.set(false);
    this.erreurs.set({});
    this.erreur.set(null);
    this.ouvert.set(true);
    // Le titre et le champ en autofocus doivent exister avant l’ouverture.
    afterNextRender(() => this.dialogue().nativeElement.showModal(), { injector: this.injector });
  }

  protected changerNom(nom: string): void {
    this.nom.set(nom);
    this.completerPosition();
  }

  /** Remplit le centre d'une ville connue, sans jamais écraser une position saisie à la main. */
  private completerPosition(): void {
    if (this.modifiee()) return;
    const vide = !this.latitude().trim() && !this.longitude().trim();
    if (!vide && !this.positionDuCatalogue()) return;
    const cherchee = cleNom(this.nom());
    const connue = this.catalogue().find((v) => cleNom(v.nom) === cherchee);
    this.latitude.set(connue ? String(connue.centre.lat) : '');
    this.longitude.set(connue ? String(connue.centre.lng) : '');
    this.positionDuCatalogue.set(!!connue);
  }

  protected changerPosition(champ: 'latitude' | 'longitude', texte: string): void {
    this.positionDuCatalogue.set(false);
    const deux = paire(texte);
    if (deux) {
      this.latitude.set(deux[0]);
      this.longitude.set(deux[1]);
    } else {
      this[champ].set(texte);
    }
  }

  protected async enregistrer(): Promise<void> {
    if (this.envoi()) return;
    const nom = this.nom().trim();
    const latitude = nombre(this.latitude());
    const longitude = nombre(this.longitude());
    const erreurs: Partial<Record<ChampVille, string>> = {};
    if (!nom) erreurs.nom = 'Écrivez le nom de la ville.';
    if (latitude === null) erreurs.latitude = 'Latitude attendue, par exemple 5.6328.';
    if (longitude === null) erreurs.longitude = 'Longitude attendue, par exemple -4.0856.';
    this.erreurs.set(erreurs);
    this.erreur.set(null);
    if (latitude === null || longitude === null || !nom) return;

    const avant = this.modifiee();
    this.envoi.set(true);
    try {
      const donnees = { nom, latitude, longitude };
      const ville = avant
        ? await this.territoire.modifierVille(avant.id, donnees)
        : await this.territoire.creerVille(PAYS, donnees);
      this.dialogue().nativeElement.close();
      this.enregistree.emit({ ville, creation: !avant });
    } catch (e) {
      this.afficherErreur(e);
    } finally {
      this.envoi.set(false);
    }
  }

  private afficherErreur(e: unknown): void {
    const details = e instanceof ErreurApi && e.statut === 422 ? e.details : {};
    const parChamp: Partial<Record<ChampVille, string>> = {};
    for (const champ of CHAMPS) if (details[champ]?.[0]) parChamp[champ] = details[champ][0];
    this.erreurs.set(parChamp);
    if (!Object.keys(parChamp).length) this.erreur.set(messageErreur(e));
  }
}
