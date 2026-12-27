import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { Pays, StatutVille, Ville, VilleAdmin, VilleCatalogue } from './types';

export interface DonneesVille {
  nom: string;
  latitude: number;
  longitude: number;
}

/** Villes de tous les pays, lues une fois par les routes publiques, pour remplir les filtres. */
@Injectable({ providedIn: 'root' })
export class TerritoireService {
  private readonly api = inject(ApiService);
  readonly villes = signal<Ville[]>([]);
  private charge: Promise<void> | null = null;

  charger(): Promise<void> {
    this.charge ??= (async () => {
      try {
        const pays = await firstValueFrom(this.api.get<Pays[]>('pays'));
        const listes = await Promise.all(
          pays.map((p) => firstValueFrom(this.api.get<Ville[]>(`pays/${p.code}/villes`))),
        );
        this.villes.set(listes.flat().sort((a, b) => a.nom.localeCompare(b.nom, 'fr')));
      } catch {
        this.charge = null;
      }
    })();
    return this.charge;
  }

  /** Villes d'un pays avec leurs indicateurs (écran Villes, admin seulement). */
  async villesAdmin(pays: string): Promise<VilleAdmin[]> {
    // 100 par page (le maximum de l'API) ; au-delà, on lit les pages suivantes plutôt que de couper.
    const villes: VilleAdmin[] = [];
    for (let page = 1; ; page++) {
      const reponse = await firstValueFrom(
        this.api.page<VilleAdmin>('admin/villes', {
          'filter[pays]': pays,
          per_page: 100,
          sort: 'nom',
          page,
        }),
      );
      villes.push(...reponse.donnees);
      if (page >= reponse.pagination.last_page) return villes;
    }
  }

  /** Les indicateurs peuvent manquer dans la réponse : on garde alors ceux de la liste. */
  changerStatut(id: string, statut: StatutVille): Promise<Partial<VilleAdmin>> {
    return firstValueFrom(this.api.patch<Partial<VilleAdmin>>(`admin/villes/${id}`, { statut }));
  }

  catalogue(pays: string): Promise<VilleCatalogue[]> {
    return firstValueFrom(this.api.get<VilleCatalogue[]>('admin/villes/catalogue', { pays }));
  }

  async creerVille(pays: string, donnees: DonneesVille): Promise<VilleAdmin> {
    const ville = await firstValueFrom(
      this.api.post<VilleAdmin>('admin/villes', { pays, statut: 'bientot', ...donnees }),
    );
    this.oublier();
    return ville;
  }

  async modifierVille(id: string, donnees: DonneesVille): Promise<VilleAdmin> {
    const ville = await firstValueFrom(this.api.patch<VilleAdmin>(`admin/villes/${id}`, donnees));
    this.oublier();
    return ville;
  }

  /** Les listes déroulantes relisent les villes à leur prochaine ouverture. */
  private oublier(): void {
    this.charge = null;
  }
}
