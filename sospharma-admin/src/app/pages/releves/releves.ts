import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService, messageErreur } from '../../noyau/api.service';
import {
  ALERTES_RELEVE,
  ORIGINES_RELEVE,
  STATUTS_RELEVE,
  TYPES_RELEVE,
  classeStatutReleve,
  distanceLisible,
  libelle,
} from '../../noyau/libelles';
import { SessionService } from '../../noyau/session.service';
import { TerritoireService } from '../../noyau/territoire.service';
import { Pagination, Releve } from '../../noyau/types';
import { EtatChargement } from '../../ui/chargement';
import { PaginationListe } from '../../ui/pagination';
import { ListeRecherche } from '../../ui/liste-recherche';

/** File des relevés : agents terrain et propositions des usagers. On traite sur la page du relevé. */
@Component({
  selector: 'app-releves',
  imports: [FormsModule, RouterLink, DatePipe, PaginationListe, EtatChargement, ListeRecherche],
  template: `
    <h1>Relevés</h1>
    <p class="mt-1 text-sm text-texte-2">
      Pharmacies relevées par les agents ou proposées par les usagers. Rien n’est publié dans l’app
      avant votre validation.
    </p>

    <div class="carte mt-5 flex flex-wrap gap-3">
      <select
        name="statut"
        aria-label="Statut"
        class="champ max-w-xs"
        [(ngModel)]="statutFiltre"
        (change)="charger(1)"
      >
        @for (s of statuts; track s[0]) {
          <option [value]="s[0]">{{ s[1] }}</option>
        }
      </select>
      <select
        name="origine"
        aria-label="Origine"
        class="champ max-w-xs"
        [(ngModel)]="origine"
        (change)="charger(1)"
      >
        <option value="">Agents et usagers</option>
        @for (o of origines; track o[0]) {
          <option [value]="o[0]">{{ o[1] }}</option>
        }
      </select>
      <select
        name="type"
        aria-label="Type"
        class="champ max-w-xs"
        [(ngModel)]="type"
        (change)="charger(1)"
      >
        <option value="">Créations et mises à jour</option>
        @for (t of types; track t[0]) {
          <option [value]="t[0]">{{ t[1] }}</option>
        }
      </select>
      @if (session.estAdmin()) {
        <app-liste-recherche
          name="ville"
          libelle="Ville"
          class="max-w-xs"
          choixVide="Toutes les villes"
          [options]="territoire.villes()"
          [(ngModel)]="ville"
          (ngModelChange)="charger(1)"
        />
      }
    </div>

    @if (releves().length) {
      <div class="carte mt-4 overflow-x-auto p-0">
        <table class="tableau">
          <thead>
            <tr>
              <th scope="col">Pharmacie</th>
              <th scope="col">Type</th>
              <th scope="col">Ville</th>
              <th scope="col">Envoyé par</th>
              <th scope="col">Reçu le</th>
              <th scope="col">Statut</th>
            </tr>
          </thead>
          <tbody>
            @for (r of releves(); track r.id) {
              <tr>
                <td class="min-w-56">
                  <a
                    [routerLink]="['/releves', r.id]"
                    class="font-medium text-marque-fonce hover:underline"
                    >{{ r.champs.nom || r.pharmacie_nom || 'Relevé sans nom' }}</a
                  >
                  @if (r.champs.adresse) {
                    <div class="text-xs text-texte-2">{{ r.champs.adresse }}</div>
                  }
                  @if (r.alertes?.length) {
                    <div class="mt-1 flex flex-wrap gap-1">
                      @for (a of r.alertes; track a) {
                        <span class="pastille-ocre">{{ alerte(a, r) }}</span>
                      }
                    </div>
                  }
                </td>
                <td class="whitespace-nowrap">
                  <span [class.pastille-grise]="r.type === 'mise_a_jour'">{{
                    texteType(r.type)
                  }}</span>
                </td>
                <td class="whitespace-nowrap">{{ r.ville?.nom ?? '—' }}</td>
                <td>
                  {{ texteOrigine(r.origine) }}
                  @if (r.agent) {
                    <div class="text-xs text-texte-2">{{ r.agent.nom }}</div>
                  }
                </td>
                <td class="whitespace-nowrap tabular-nums">
                  {{ r.recu_le | date: 'd MMM y, HH:mm' }}
                </td>
                <td>
                  <span [class]="classe(r.statut)">{{ texteStatut(r.statut) }}</span>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else if (!charge() && !erreur()) {
      <p class="carte mt-4 text-center text-texte-2">
        {{
          statutFiltre === 'envoye'
            ? 'Aucun relevé à valider avec ces filtres.'
            : 'Aucun relevé avec ces filtres.'
        }}
      </p>
    }
    <app-etat [charge]="charge()" [erreur]="erreur()" />
    <app-pagination [pagination]="pagination()" (page)="charger($event)" />
  `,
})
export class Releves implements OnInit {
  private readonly api = inject(ApiService);
  protected readonly session = inject(SessionService);
  protected readonly territoire = inject(TerritoireService);

  /** Filtre reçu par l'adresse (`?statut=envoye` depuis le tableau de bord). */
  readonly statut = input<string>();

  // L'API ne liste qu'un statut à la fois : pas de choix « tous ».
  protected statutFiltre = 'envoye';
  protected origine = '';
  protected type = '';
  protected ville = '';

  protected readonly releves = signal<Releve[]>([]);
  protected readonly pagination = signal<Pagination | null>(null);
  protected readonly charge = signal(true);
  protected readonly erreur = signal<string | null>(null);
  protected readonly statuts = Object.entries(STATUTS_RELEVE);
  protected readonly origines = Object.entries(ORIGINES_RELEVE);
  protected readonly types = Object.entries(TYPES_RELEVE);
  protected readonly classe = classeStatutReleve;

  ngOnInit(): void {
    this.statutFiltre = this.statut() ?? 'envoye';
    void this.territoire.charger();
    void this.charger(1);
  }

  protected texteStatut(s: string): string {
    return libelle(STATUTS_RELEVE, s);
  }

  protected texteType(t: string): string {
    return libelle(TYPES_RELEVE, t);
  }

  protected texteOrigine(o: string): string {
    return libelle(ORIGINES_RELEVE, o);
  }

  protected alerte(code: string, r: Releve): string {
    if (code === 'photo_loin' && r.ecart_fiche_m) {
      return `Photo à ${distanceLisible(r.ecart_fiche_m)} de la fiche`;
    }
    return ALERTES_RELEVE[code]?.court ?? code;
  }

  protected async charger(page: number): Promise<void> {
    this.charge.set(true);
    this.erreur.set(null);
    try {
      // Sans tri demandé : l'API met les agents, puis les usagers les plus fiables, en tête.
      const r = await firstValueFrom(
        this.api.page<Releve>('admin/releves', {
          'filter[statut]': this.statutFiltre,
          'filter[origine]': this.origine,
          'filter[type]': this.type,
          'filter[ville]': this.ville,
          page,
          per_page: 20,
        }),
      );
      this.releves.set(r.donnees);
      this.pagination.set(r.pagination);
    } catch (e) {
      this.releves.set([]);
      this.pagination.set(null);
      this.erreur.set(messageErreur(e));
    } finally {
      this.charge.set(false);
    }
  }
}
