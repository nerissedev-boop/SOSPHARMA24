import { Component, computed, inject, input, model, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideAngularModule, RotateCcw, X } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, messageErreur } from '../../noyau/api.service';
import { telephoneLisible } from '../../noyau/libelles';
import { BilanImportPharmacies, LigneImportPharmacie, Reference } from '../../noyau/types';

export type FiltreApercu = 'toutes' | 'creer' | 'mettre_a_jour' | 'inchangee' | 'a_regarder';

export type LibellesActions = Record<string, { texte: string; classe: string }>;

export const ACTIONS_IMPORT: LibellesActions = {
  creer: { texte: 'À créer', classe: 'pastille-verte' },
  mettre_a_jour: { texte: 'Mise à jour', classe: 'pastille-verte' },
  inchangee: { texte: 'Déjà à jour', classe: 'pastille-grise' },
  ambigue: { texte: 'Ambiguë', classe: 'pastille-ocre' },
  erreur: { texte: 'Erreur', classe: 'pastille-ocre' },
  retiree: { texte: 'Retirée', classe: 'pastille-grise' },
  // Retirée par l'API à la dernière lecture, remise depuis : elle revient au prochain aperçu.
  remise: { texte: 'Remise', classe: 'pastille-grise' },
};

const FILTRES_IMPORT: { cle: FiltreApercu; texte: string }[] = [
  { cle: 'toutes', texte: 'Toutes' },
  { cle: 'a_regarder', texte: 'À regarder' },
  { cle: 'creer', texte: 'À créer' },
  { cle: 'mettre_a_jour', texte: 'Mises à jour' },
  { cle: 'inchangee', texte: 'Déjà à jour' },
];

const METHODES: Record<string, string> = {
  id: 'par identifiant',
  telephone: 'par téléphone',
  nom: 'par nom',
};

const CHAMPS: Record<string, string> = {
  nom: 'nom',
  pharmacien: 'pharmacien',
  adresse: 'adresse',
  quartier: 'quartier',
  zone: 'commune',
  telephone: 'téléphone',
  telephones: 'numéros ajoutés',
  whatsapp: 'WhatsApp',
  position: 'position',
  h24: '24 h/24',
  services: 'services',
  assurances: 'assurances',
};

/**
 * Avertissements de NumerosTelephone (numéro recollé, début inhabituel, « 1 » ignoré) et morceaux illisibles.
 * L'API les mêle aux autres messages de la ligne, sans code : on les reconnaît à leur début.
 */
const AVERTISSEMENT_NUMERO =
  /^(Numéro corrigé|Numéro au début inhabituel|Chiffre « 1 » ignoré|Téléphone illisible|WhatsApp illisible)/;

const MODELE =
  'nom;pharmacien;adresse;quartier;commune;telephone;whatsapp;latitude;longitude;h24;services;assurances;id\n' +
  "Pharmacie de l'Étoile;M. KOFFI Alain;Boulevard Latrille, face à la station;Riviera 2;Cocody;07 07 12 34 56 / 27 22 44 55 66;;5.3601;-3.9612;non;;;\n" +
  'Pharmacie du Marché;;;;Adjamé;0505050505;;;;oui;;;\n';

/** Modèle de tableur, le même pour l'annuaire et pour la liste de garde de la semaine. */
export function telechargerModele(): void {
  const url = URL.createObjectURL(new Blob(['﻿' + MODELE], { type: 'text/csv;charset=utf-8' }));
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = 'modele-pharmacies.csv';
  lien.click();
  URL.revokeObjectURL(url);
}

/** Message de l'API sur une fiche désactivée : il ne vaut plus une fois la fiche réactivée ici. */
const FICHE_DESACTIVEE = /^Fiche désactivée/;

/**
 * Aperçu ligne par ligne d'un import de tableur au format de l'annuaire (pharmacies, liste de garde) :
 * filtres, résultat de chaque ligne, numéros lus, et bouton pour retirer une ligne avant l'enregistrement.
 * Une fiche reconnue mais désactivée peut être réactivée sur sa ligne, avant ou après l'enregistrement.
 * Le titre et les compteurs de l'écran se placent dans la balise, à gauche des filtres.
 */
@Component({
  selector: 'app-apercu-import',
  imports: [RouterLink, LucideAngularModule],
  template: `
    @let b = bilan();
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div><ng-content /></div>
      <div class="flex flex-wrap gap-1 text-xs">
        @for (f of filtres(); track f.cle) {
          <button
            type="button"
            class="rounded-full border px-3 py-1"
            [class]="
              filtre() === f.cle
                ? 'border-marque bg-marque text-white'
                : 'border-surface bg-surface hover:bg-filet'
            "
            [attr.aria-pressed]="filtre() === f.cle"
            (click)="filtre.set(f.cle)"
          >
            {{ f.texte }}
          </button>
        }
      </div>
    </div>

    <div class="mt-4 overflow-x-auto">
      <table class="tableau">
        <thead>
          <tr>
            <th></th>
            <th>Ligne</th>
            <th>Pharmacie</th>
            <th>Résultat</th>
            <th>Commune</th>
            <th>Adresse</th>
            <th>Numéros</th>
            <th>Autres informations</th>
          </tr>
        </thead>
        <tbody>
          @for (l of visibles(); track l.ligne) {
            @let retiree = estRetiree(l);
            <tr [class.opacity-50]="retiree">
              <td>
                @if (b.simulation && (retirable(l) || retiree || l.action === 'retiree')) {
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-surface px-2 py-0.5 text-xs hover:bg-filet"
                    [title]="
                      retiree ? 'Remettre cette ligne dans l’import' : 'Ne pas importer cette ligne'
                    "
                    (click)="basculer.emit(l.ligne)"
                  >
                    <lucide-icon [img]="retiree ? RotateCcw : X" [size]="12" />
                    {{ retiree ? 'Remettre' : 'Retirer' }}
                  </button>
                }
              </td>
              <td class="text-texte-2 tabular-nums">{{ l.ligne }}</td>
              <td class="min-w-48">
                <div class="font-medium" [class.line-through]="retiree">{{ l.nom }}</div>
                @if (l.pharmacie) {
                  <div class="text-xs text-texte-2">
                    Fiche :
                    <a
                      [routerLink]="['/pharmacies', l.pharmacie.id]"
                      target="_blank"
                      class="text-marque-fonce hover:underline"
                      >{{ l.pharmacie.nom }}</a
                    >
                    @if (l.methode) {
                      ({{ methode(l.methode) }})
                    }
                  </div>
                  @if (l.desactivee) {
                    @if (reactivees().has(l.pharmacie.id)) {
                      <p class="mt-1 text-xs text-marque-fonce" role="status">Fiche réactivée</p>
                    } @else {
                      <button
                        type="button"
                        class="mt-1 rounded-full bg-surface px-2 py-0.5 text-xs hover:bg-filet"
                        [disabled]="enCours() !== null"
                        [attr.aria-label]="'Réactiver la fiche ' + l.pharmacie.nom"
                        (click)="reactiver(l.pharmacie)"
                      >
                        {{ enCours() === l.pharmacie.id ? 'Réactivation…' : 'Réactiver la fiche' }}
                      </button>
                      @if (echec()?.id === l.pharmacie.id) {
                        <p class="mt-1 text-xs text-ocre" role="alert">{{ echec()?.message }}</p>
                      }
                    }
                  }
                }
              </td>
              <td>
                @let a = action(etat(l, retiree));
                <span [class]="a.classe">{{ a.texte }}</span>
              </td>
              @for (c of colonnes; track c.valeur) {
                <td [class]="c.classe">
                  @let v = cellule(l, c.valeur, c.champ);
                  @if (v.ancien !== null) {
                    <div class="text-xs text-texte-2 line-through">{{ v.ancien }}</div>
                  }
                  @if (v.nouveau !== null) {
                    <div [class.text-marque-fonce]="v.change" [class.font-medium]="v.change">
                      {{ v.nouveau }}
                    </div>
                  } @else {
                    <span class="text-texte-2">—</span>
                  }
                </td>
              }
              <td class="whitespace-nowrap tabular-nums">
                @for (n of numeros(l); track n.numero) {
                  <div [class.font-medium]="n.ajoute" [class.text-marque-fonce]="n.ajoute">
                    {{ n.lisible }}
                    @if (n.ajoute) {
                      <span class="text-xs font-normal"> ajouté</span>
                    }
                  </div>
                } @empty {
                  <span class="text-texte-2">—</span>
                }
              </td>
              <td class="min-w-48 text-xs">
                @for (a of autres(l); track a) {
                  <div>{{ a }}</div>
                }
                @for (m of messages(l); track $index) {
                  <div [class]="classeMessage(l, m)">{{ m }}</div>
                }
              </td>
            </tr>
          } @empty {
            <tr>
              <td colspan="8" class="py-6 text-center text-texte-2">
                Aucune ligne pour ce filtre.
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class ApercuImport {
  private readonly api = inject(ApiService);

  readonly bilan = input.required<BilanImportPharmacies>();
  /** Numéros des lignes retirées à la main ; l'écran les envoie dans `exclure[]`. */
  readonly retirees = input<ReadonlySet<number>>(new Set());
  readonly actions = input<LibellesActions>(ACTIONS_IMPORT);
  readonly filtres = input(FILTRES_IMPORT);
  /** Lignes que l'enregistrement appliquerait : celles-là seules peuvent être retirées. */
  readonly retirables = input<readonly string[]>(['creer', 'mettre_a_jour']);
  readonly filtre = model<FiltreApercu>('toutes');
  readonly basculer = output<number>();

  protected readonly visibles = computed<LigneImportPharmacie[]>(() => {
    const f = this.filtre();
    const lignes = this.bilan().lignes;
    if (f === 'toutes') return lignes;
    if (f === 'a_regarder')
      return lignes.filter(
        (l) => l.action === 'erreur' || l.action === 'ambigue' || l.messages.length > 0,
      );
    return lignes.filter((l) => l.action === f);
  });

  /** Identifiants des fiches réactivées ici ; ils restent justes d'une simulation à l'autre. */
  protected readonly reactivees = signal<ReadonlySet<string>>(new Set());
  protected readonly enCours = signal<string | null>(null);
  protected readonly echec = signal<{ id: string; message: string } | null>(null);

  protected readonly X = X;
  protected readonly RotateCcw = RotateCcw;

  /** Écrit tout de suite, même pendant l'aperçu : d'où la confirmation. */
  protected async reactiver(fiche: Reference): Promise<void> {
    if (
      !confirm(
        `Réactiver « ${fiche.nom} » ? Elle sera de nouveau visible dans l’app tout de suite. Vérifiez qu’elle est ouverte et que ce n’est pas un doublon.`,
      )
    )
      return;
    this.enCours.set(fiche.id);
    this.echec.set(null);
    try {
      await firstValueFrom(this.api.patch(`admin/pharmacies/${fiche.id}`, { actif: true }));
      this.reactivees.update((avant) => new Set(avant).add(fiche.id));
    } catch (e) {
      this.echec.set({ id: fiche.id, message: messageErreur(e) });
    } finally {
      this.enCours.set(null);
    }
  }

  protected messages(l: LigneImportPharmacie): string[] {
    return l.pharmacie && this.reactivees().has(l.pharmacie.id)
      ? l.messages.filter((m) => !FICHE_DESACTIVEE.test(m))
      : l.messages;
  }

  protected retirable(l: LigneImportPharmacie): boolean {
    return this.retirables().includes(l.action);
  }

  /** Retirée à la main dans l'aperçu, ou par l'API dans un import enregistré. */
  protected estRetiree(l: LigneImportPharmacie): boolean {
    return this.retirees().has(l.ligne) || (l.action === 'retiree' && !this.bilan().simulation);
  }

  protected etat(l: LigneImportPharmacie, retiree: boolean): string {
    if (retiree) return 'retiree';
    return l.action === 'retiree' ? 'remise' : l.action;
  }

  protected action(a: string) {
    return this.actions()[a] ?? ACTIONS_IMPORT[a] ?? { texte: a, classe: 'pastille-grise' };
  }

  protected methode(m: string): string {
    return METHODES[m] ?? m;
  }

  /** Colonnes de l'aperçu : clé dans `valeurs`, et nom du champ dans `changements` / `avant`. */
  protected readonly colonnes = [
    { valeur: 'commune', champ: 'zone', classe: 'whitespace-nowrap' },
    { valeur: 'adresse', champ: 'adresse', classe: 'min-w-64 text-xs' },
  ] as const;

  /** Valeur lue, et pour une mise à jour l'ancienne valeur de la fiche (barrée à l'écran). */
  protected cellule(l: LigneImportPharmacie, valeur: 'commune' | 'adresse', champ: string) {
    const nouveau = l.valeurs?.[valeur] ?? null;
    const change = l.changements.includes(champ);
    const ancien = change && l.avant ? (l.avant[champ] as string | null) : null;
    return { nouveau, ancien, change };
  }

  /**
   * Tous les numéros lus sur la ligne, le premier étant le principal. Une mise à jour ne retire aucun numéro
   * de la fiche : on marque seulement ceux qu'elle n'a pas encore (`avant.telephones`).
   */
  protected numeros(
    l: LigneImportPharmacie,
  ): { numero: string; lisible: string; ajoute: boolean }[] {
    const v = l.valeurs;
    if (!v) return [];
    const lus = v.telephones ?? (v.telephone ? [v.telephone] : []);
    const connus =
      l.action === 'mettre_a_jour' && l.changements.includes('telephones')
        ? ((l.avant?.['telephones'] as string[] | undefined) ?? [])
        : null;
    return lus.map((numero) => ({
      numero,
      lisible: telephoneLisible(numero),
      ajoute: connus !== null && !connus.includes(numero),
    }));
  }

  /** Erreur ou doublon : la ligne est écartée. Numéro corrigé ou douteux : à vérifier avant d'enregistrer. */
  protected classeMessage(l: LigneImportPharmacie, message: string): string {
    if (l.action === 'erreur' || l.action === 'ambigue') return 'font-medium text-ocre';
    return AVERTISSEMENT_NUMERO.test(message) ? 'text-ocre' : 'text-texte-2';
  }

  /** Pharmacien, quartier, WhatsApp, position, 24 h/24, services, assurances : seulement ce que le fichier donne. */
  protected autres(l: LigneImportPharmacie): string[] {
    const v = l.valeurs;
    if (!v) return [];
    const liste: string[] = [];
    if (v.pharmacien) liste.push(`Pharmacien : ${v.pharmacien}`);
    if (v.quartier) liste.push(`Quartier : ${v.quartier}`);
    if (v.whatsapp) liste.push(`WhatsApp : ${telephoneLisible(v.whatsapp)}`);
    if (v.position) liste.push(`Position : ${v.position.lat}, ${v.position.lng}`);
    if (v.h24 !== null) liste.push(v.h24 ? 'Ouverte 24 h/24' : 'Pas 24 h/24');
    if (v.services.length) liste.push(`Services : ${v.services.join(', ')}`);
    if (v.assurances.length) liste.push(`Assurances : ${v.assurances.join(', ')}`);
    const autresChangements = l.changements.filter(
      (c) => !['zone', 'adresse', 'telephone'].includes(c),
    );
    if (autresChangements.length) liste.push(`Change aussi : ${this.champs(autresChangements)}`);
    return liste;
  }

  protected champs(liste: string[]): string {
    return liste.map((c) => CHAMPS[c] ?? c).join(', ');
  }
}
