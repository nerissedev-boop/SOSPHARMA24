import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ArrowLeft, Download, FileUp, LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, messageErreur } from '../../noyau/api.service';
import { TerritoireService } from '../../noyau/territoire.service';
import { BilanImportPharmacies, Reference } from '../../noyau/types';
import { ApercuImport, FiltreApercu, telechargerModele } from './apercu-import';

/** Remplir l'annuaire d'une ville depuis un tableur : la pharmacie existe → mise à jour, sinon création. */
@Component({
  selector: 'app-import-pharmacies',
  imports: [FormsModule, RouterLink, LucideAngularModule, ApercuImport],
  template: `
    <a
      routerLink="/pharmacies"
      class="inline-flex items-center gap-1 text-sm text-marque hover:underline"
    >
      <lucide-icon [img]="ArrowLeft" [size]="14" /> Pharmacies
    </a>
    <h1 class="mt-2">Importer des pharmacies</h1>
    <p class="mt-1 max-w-3xl text-sm text-texte-2">
      Si la pharmacie existe déjà, sa fiche est mise à jour ; sinon elle est créée. Une pharmacie
      existante est reconnue par la colonne <code>id</code>, puis par son téléphone, puis par son
      nom dans la même commune. Une cellule vide ne remplace rien.
    </p>
    <p class="mt-1 text-sm">
      Vous avez le texte de la liste de l'Ordre (« PHCIE … / M. … - TEL. … ») plutôt qu'un tableur ?
      <a routerLink="/gardes/liste-officielle" class="text-marque hover:underline">Collez-le ici</a
      >.
    </p>
    <p class="mt-1 text-sm">
      Pour une grosse mise à jour&nbsp;:
      <a routerLink="/pharmacies" class="text-marque hover:underline">exportez la liste</a>,
      corrigez-la dans Excel, puis importez-la ici. La colonne <code>id</code> fait reconnaître
      chaque fiche.
    </p>

    <div class="carte mt-5 space-y-4">
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label class="etiquette" for="ville">Ville</label>
          <select
            id="ville"
            name="ville"
            class="champ"
            [(ngModel)]="ville"
            (ngModelChange)="changerVille()"
          >
            <option value="" disabled>Choisir…</option>
            @for (v of territoire.villes(); track v.id) {
              <option [value]="v.id">{{ v.nom }}</option>
            }
          </select>
        </div>
        <div>
          <span class="etiquette">Fichier CSV</span>
          <label class="bouton-secondaire w-full cursor-pointer">
            <lucide-icon [img]="FileUp" [size]="16" />
            {{ fichier()?.name ?? 'Choisir un fichier…' }}
            <input
              type="file"
              accept=".csv,text/csv,text/plain"
              class="hidden"
              (change)="choisir($event)"
            />
          </label>
        </div>
      </div>
      <div class="rounded-lg bg-surface px-4 py-3 text-xs text-texte-2">
        La <strong>ville</strong> se choisit ci-dessus : un fichier par ville. Dans le fichier,
        seule la colonne <strong>nom</strong> est obligatoire. Facultatives : pharmacien, adresse,
        quartier, <strong>commune</strong> (nom tel qu’affiché ci-dessous), telephone (plusieurs
        numéros séparés par « / », le premier est le principal), whatsapp, latitude, longitude, h24
        (oui/non), services et assurances (séparés par « | »), id. Séparateur « ; » ou « , ». Depuis
        Excel : Enregistrer sous › CSV UTF-8.
        <button
          type="button"
          class="ml-1 inline-flex items-center gap-1 text-marque hover:underline"
          (click)="telechargerModele()"
        >
          <lucide-icon [img]="Download" [size]="12" /> Télécharger un modèle
        </button>
      </div>
      @if (ville) {
        <div class="text-sm">
          <div class="etiquette">
            Communes de {{ nomVille() }}, à écrire dans la colonne « commune »
          </div>
          @if (communes().length) {
            <div class="flex flex-wrap gap-1.5">
              @for (c of communes(); track c.id) {
                <button
                  type="button"
                  class="pastille-grise cursor-copy hover:bg-marque-clair"
                  title="Copier le nom"
                  (click)="copier(c.nom)"
                >
                  {{ c.nom }}
                </button>
              }
            </div>
            <p class="mt-1 text-xs text-texte-2">
              Majuscules et accents sans importance. Cellule vide : la commune est déduite de la
              latitude et de la longitude, sinon la pharmacie est rattachée à la ville seule.
              @if (copie()) {
                <span class="text-marque-fonce">« {{ copie() }} » copié.</span>
              }
            </p>
          } @else {
            <p class="text-xs text-texte-2">
              Aucune commune enregistrée pour cette ville : laissez la colonne vide.
            </p>
          }
        </div>
      }
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="bouton-principal"
          [disabled]="!pret() || envoi()"
          (click)="envoyer(true)"
        >
          {{ envoi() ? 'Lecture…' : 'Prévisualiser' }}
        </button>
      </div>
      @if (erreur()) {
        <p class="erreur">{{ erreur() }}</p>
      }
      @if (enregistre()) {
        <p class="succes">{{ enregistre() }}</p>
      }
    </div>

    @if (bilan(); as b) {
      <div class="carte mt-5">
        <app-apercu-import
          [bilan]="b"
          [retirees]="retirees()"
          [(filtre)]="filtre"
          (basculer)="basculer($event)"
        >
          <h2>
            {{ b.simulation ? 'Aperçu : rien n’est encore enregistré' : 'Import enregistré' }}
          </h2>
          <p class="mt-1 text-sm">
            <span class="text-marque-fonce">{{ b.creees }} à créer</span> ·
            <span class="text-ocre">{{ b.mises_a_jour }} mises à jour</span> ·
            {{ b.inchangees }} déjà à jour ·
            <span [class.text-ocre]="b.ambigues + b.erreurs > 0"
              >{{ b.ambigues + b.erreurs }} à regarder</span
            >
            @if (nombreRetirees()) {
              · {{ nombreRetirees() }} retirées
            }
          </p>
        </app-apercu-import>

        @if (b.simulation) {
          <div class="mt-4 flex flex-wrap items-center gap-3 border-t border-filet pt-4">
            <button
              type="button"
              class="bouton-principal"
              [disabled]="envoi() || aEnregistrer().creees + aEnregistrer().misesAJour === 0"
              (click)="envoyer(false)"
            >
              Enregistrer {{ aEnregistrer().creees }} créations et
              {{ aEnregistrer().misesAJour }} mises à jour
            </button>
            @if (retirees().size) {
              <button
                type="button"
                class="text-sm text-marque hover:underline"
                (click)="toutRemettre()"
              >
                Tout remettre
              </button>
            }
            @if (b.ambigues + b.erreurs > 0) {
              <span class="text-sm text-texte-2"
                >Les lignes à regarder seront laissées de côté. Corrigez le fichier et relancez pour
                les reprendre.</span
              >
            }
            @if (retirees().size) {
              <span class="text-sm text-texte-2"
                >Une ligne retirée change parfois le rapprochement des autres : « Prévisualiser » à
                nouveau pour le vérifier.</span
              >
            }
          </div>
        }
      </div>
    }
  `,
})
export class ImportPharmacies implements OnInit {
  private readonly api = inject(ApiService);
  protected readonly territoire = inject(TerritoireService);

  protected ville = '';
  protected readonly fichier = signal<File | null>(null);
  protected readonly bilan = signal<BilanImportPharmacies | null>(null);
  protected readonly filtre = signal<FiltreApercu>('toutes');
  protected readonly envoi = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly enregistre = signal<string | null>(null);
  protected readonly communes = signal<Reference[]>([]);
  protected readonly copie = signal<string | null>(null);
  /** Numéros des lignes retirées de l'import par l'administrateur, dans l'aperçu. */
  protected readonly retirees = signal<ReadonlySet<number>>(new Set());
  protected readonly nombreRetirees = computed(
    () => this.bilan()?.retirees ?? this.retirees().size,
  );

  /** Ce que « Enregistrer » écrira vraiment : les lignes retirées ne comptent plus. */
  protected readonly aEnregistrer = computed(() => {
    const r = this.retirees();
    const lignes = (this.bilan()?.lignes ?? []).filter((l) => !r.has(l.ligne));
    return {
      creees: lignes.filter((l) => l.action === 'creer').length,
      misesAJour: lignes.filter((l) => l.action === 'mettre_a_jour').length,
    };
  });

  protected readonly ArrowLeft = ArrowLeft;
  protected readonly FileUp = FileUp;
  protected readonly Download = Download;

  protected toutRemettre(): void {
    this.retirees.set(new Set());
  }

  protected basculer(ligne: number): void {
    this.retirees.update((avant) => {
      const apres = new Set(avant);
      if (!apres.delete(ligne)) apres.add(ligne);
      return apres;
    });
  }

  ngOnInit(): void {
    void this.territoire.charger().then(() => {
      if (!this.ville && this.territoire.villes().length === 1) {
        this.ville = this.territoire.villes()[0].id;
        void this.changerVille();
      }
    });
  }

  protected nomVille(): string {
    return this.territoire.villes().find((v) => v.id === this.ville)?.nom ?? '';
  }

  /** Communes de la ville choisie (route publique), pour savoir quoi écrire dans la colonne « commune ». */
  protected async changerVille(): Promise<void> {
    this.bilan.set(null);
    this.retirees.set(new Set());
    this.communes.set([]);
    this.copie.set(null);
    if (!this.ville) return;
    try {
      const liste = await firstValueFrom(this.api.get<Reference[]>(`villes/${this.ville}/zones`));
      this.communes.set([...liste].sort((a, b) => a.nom.localeCompare(b.nom, 'fr')));
    } catch (e) {
      this.erreur.set(messageErreur(e));
    }
  }

  protected copier(nom: string): void {
    void navigator.clipboard?.writeText(nom).then(() => this.copie.set(nom));
  }

  protected pret(): boolean {
    return !!this.ville && !!this.fichier();
  }

  protected choisir(evenement: Event): void {
    const entree = evenement.target as HTMLInputElement;
    this.fichier.set(entree.files?.[0] ?? null);
    entree.value = '';
    this.bilan.set(null);
    this.retirees.set(new Set());
    this.enregistre.set(null);
  }

  protected readonly telechargerModele = telechargerModele;

  protected async envoyer(simulation: boolean): Promise<void> {
    const fichier = this.fichier();
    if (!fichier || !this.ville) return;
    if (!simulation && !confirm('Enregistrer ces créations et mises à jour dans l’annuaire ?'))
      return;

    const formulaire = new FormData();
    formulaire.append('ville', this.ville);
    formulaire.append('fichier', fichier);
    formulaire.append('simulation', simulation ? '1' : '0');
    for (const n of this.retirees()) formulaire.append('exclure[]', String(n));

    this.envoi.set(true);
    this.erreur.set(null);
    this.enregistre.set(null);
    try {
      const b = await firstValueFrom(
        this.api.post<BilanImportPharmacies>('admin/pharmacies/import', formulaire),
      );
      this.bilan.set(b);
      this.filtre.set(simulation && b.ambigues + b.erreurs > 0 ? 'a_regarder' : 'toutes');
      if (!simulation) {
        this.retirees.set(new Set());
        this.enregistre.set(`${b.creees} pharmacies créées et ${b.mises_a_jour} mises à jour.`);
      }
    } catch (e) {
      this.erreur.set(messageErreur(e));
    } finally {
      this.envoi.set(false);
    }
  }
}
