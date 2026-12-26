import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import localeFr from '@angular/common/locales/fr';
import { LOCALE_ID } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ReleveDetail } from '../../noyau/types';
import { FicheReleve } from './fiche-releve';

registerLocaleData(localeFr);

const adresse = `${environment.apiUrl}/admin/releves/re_1`;

function releve(autres: Partial<ReleveDetail> = {}): ReleveDetail {
  return {
    id: 're_1',
    type: 'creation',
    statut: 'envoye',
    origine: 'public',
    commentaire: null,
    ville: { id: 'vi_abj', nom: 'Abidjan' },
    position: { lat: 5.35, lng: -4.01 },
    precision_m: 8,
    champs: { nom: 'Pharmacie du Marché', telephone: '+2250707123456' },
    photos: [{ id: 'pr_1', type: 'facade' }],
    releve_le: '2026-12-20T09:00:00Z',
    recu_le: '2026-12-20T09:05:00Z',
    traite_le: null,
    agent: null,
    appareil: { acceptees: 2, refusees: 0 },
    traite_par: null,
    pharmacie: null,
    comparaison: [
      { champ: 'nom', avant: null, apres: 'Pharmacie du Marché', modifie: true },
      { champ: 'position', avant: null, apres: { lat: 5.35, lng: -4.01 }, modifie: true },
    ],
    doublons: [],
    ...autres,
  };
}

describe('FicheReleve', () => {
  let fixture: ComponentFixture<FicheReleve>;
  let http: HttpTestingController;
  const racine = () => fixture.nativeElement as HTMLElement;

  async function stable(): Promise<void> {
    await new Promise((fin) => setTimeout(fin));
    await fixture.whenStable();
  }

  async function ouvrir(r: ReleveDetail): Promise<void> {
    fixture = TestBed.createComponent(FicheReleve);
    fixture.componentRef.setInput('id', r.id);
    fixture.detectChanges();
    http.expectOne(adresse).flush({ success: true, data: r });
    await stable();
    http
      .match((q) => q.url.includes('/photos/'))
      .forEach((q) => q.flush(new Blob(['x'], { type: 'image/jpeg' })));
    await stable();
  }

  function saisir(id: string, valeur: string): void {
    const champ = racine().querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!;
    champ.value = valeur;
    champ.dispatchEvent(new Event(champ.tagName === 'SELECT' ? 'change' : 'input'));
  }

  const bouton = (texte: string) =>
    [...racine().querySelectorAll('button')].find((b) => b.textContent?.includes(texte));

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [FicheReleve],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOCALE_ID, useValue: 'fr' },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    URL.createObjectURL = vi.fn(() => 'blob:photo');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => vi.restoreAllMocks());

  it('demande l’adresse avant de créer, puis n’envoie que les corrections', async () => {
    await ouvrir(releve());
    bouton('Valider et créer la fiche')!.click();
    await stable();
    http.expectNone(`${adresse}/valider`);
    expect(racine().textContent).toContain('Renseignez le nom et l’adresse');

    saisir('champ-adresse', 'Face au marché');
    saisir('champ-telephone', '05 05 11 22 33');
    bouton('Valider et créer la fiche')!.click();

    const requete = http.expectOne(`${adresse}/valider`);
    expect(requete.request.body).toEqual({
      corrections: { adresse: 'Face au marché', telephone: '+2250505112233' },
    });
    requete.flush({ success: true, data: {} });
    await stable();
    http.expectOne(adresse).flush({ success: true, data: releve({ statut: 'valide' }) });
    await stable();
    expect(racine().textContent).toContain('Relevé validé.');
    expect(bouton('Valider et')).toBeUndefined();
  });

  it('met à jour la fiche existante choisie parmi les doublons, sans pouvoir effacer un numéro', async () => {
    await ouvrir(
      releve({
        doublons: [
          {
            id: 'ph_marche',
            nom: 'Pharmacie du Marché',
            telephone: null,
            distance_m: 12,
            actif: false,
            ecarte_par_usager: false,
          },
        ],
      }),
    );
    expect(racine().textContent).toContain('Désactivée');
    saisir('cible', 'ph_marche');
    saisir('champ-telephone', '');
    await stable();
    bouton('Valider et mettre à jour')!.click();
    await stable();
    http.expectNone(`${adresse}/valider`);
    expect(racine().textContent).toContain('ne videz pas ce champ');

    saisir('champ-telephone', '07 07 12 34 56');
    bouton('Valider et mettre à jour')!.click();
    expect(http.expectOne(`${adresse}/valider`).request.body).toEqual({
      fusionner_avec: 'ph_marche',
    });
  });

  it('ne valide pas sans façade, et ne renvoie pas une proposition d’usager', async () => {
    await ouvrir(releve({ photos: [] }));
    expect((bouton('Valider et créer la fiche') as HTMLButtonElement).disabled).toBe(true);
    expect(bouton('Demander une correction')).toBeUndefined();
  });

  it('renvoie le relevé d’un agent avec une explication', async () => {
    await ouvrir(releve({ origine: 'agent', agent: { id: 'us_1', nom: 'Awa' }, appareil: null }));
    expect((bouton('Demander une correction') as HTMLButtonElement).disabled).toBe(true);
    saisir('raison', 'Photo floue');
    await stable();
    bouton('Demander une correction')!.click();
    expect(http.expectOne(`${adresse}/a-corriger`).request.body).toEqual({
      commentaire: 'Photo floue',
    });
  });

  it('garde le relevé à l’écran si l’API refuse', async () => {
    await ouvrir(releve());
    saisir('raison', 'Hors sujet');
    await stable();
    bouton('Rejeter le relevé')!.click();
    http
      .expectOne(`${adresse}/rejeter`)
      .flush(
        { success: false, error: { code: 'CONFLICT', message: 'Ce relevé a déjà été traité.' } },
        { status: 409, statusText: 'Conflict' },
      );
    await stable();
    expect(racine().textContent).toContain('Ce relevé a déjà été traité.');
    expect(bouton('Rejeter le relevé')).toBeDefined();
  });
});
