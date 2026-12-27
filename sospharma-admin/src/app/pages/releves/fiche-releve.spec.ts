import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import localeFr from '@angular/common/locales/fr';
import { LOCALE_ID } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { Pharmacie, ReleveDetail } from '../../noyau/types';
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

/** Mise à jour envoyée par un usager : façade, position et horaires. */
function miseAJour(autres: Partial<ReleveDetail> = {}): ReleveDetail {
  const samedi = { jour: 6, ouverture: '08:00', fermeture: '13:00' };
  return releve({
    type: 'mise_a_jour',
    champs: {},
    pharmacie_nom: 'Pharmacie du Marché',
    pharmacie: {
      id: 'ph_marche',
      nom: 'Pharmacie du Marché',
      actif: true,
      photo_facade: 'https://api.test/facade.jpg',
    },
    champs_ecartes: [],
    alertes: [],
    comparaison: [
      {
        champ: 'horaires',
        avant: [{ jour: 1, ouverture: '08:00', fermeture: '19:00' }, samedi],
        apres: [{ jour: 1, ouverture: '08:00', fermeture: '20:00' }, samedi],
        modifie: true,
      },
      {
        champ: 'position',
        avant: { lat: 5.36, lng: -4.01 },
        apres: { lat: 5.35, lng: -4.01 },
        modifie: true,
        ecart_m: 640,
      },
    ],
    ...autres,
  });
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

  /** Ouvre une mise à jour d'usager, avec la position que l'API donne à la fiche visée. */
  async function ouvrirMiseAJour(
    r: ReleveDetail,
    fiche: Pick<Pharmacie, 'position' | 'position_confirmee_le'>,
  ): Promise<void> {
    await ouvrir(r);
    http
      .expectOne(`${environment.apiUrl}/admin/pharmacies/ph_marche`)
      .flush({ success: true, data: fiche });
    await stable();
  }

  const caseReprendre = (champ: string) =>
    racine().querySelector<HTMLInputElement>(`input[name="reprendre-${champ}"]`)!;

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

  it('dit pourquoi un ancien envoi n’a plus ni photo ni position', async () => {
    await ouvrir(
      miseAJour({
        statut: 'valide',
        position: null,
        precision_m: null,
        photos: [],
        comparaison: [],
        traite_le: '2026-12-27T10:00:00Z',
        donnees_effacees_le: '2027-12-28T03:45:00Z',
      }),
    );
    expect(racine().textContent).toContain('Photo d’origine et position effacées le');
    expect(racine().textContent).not.toContain('Aucune photo reçue');
    expect(racine().textContent).not.toContain('Voir sur la carte');
  });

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

  it('explique les alertes et montre la façade actuelle à côté de la nouvelle', async () => {
    await ouvrirMiseAJour(
      miseAJour({
        ecart_fiche_m: 640,
        alertes: ['photo_loin', 'position_simulee', 'autres_en_attente'],
        autres_en_attente: [{ id: 're_2', origine: 'agent', releve_le: '2026-12-21T09:00:00Z' }],
      }),
      { position: { lat: 5.36, lng: -4.01 }, position_confirmee_le: null },
    );
    expect(racine().querySelector('h1')?.textContent).toBe('Pharmacie du Marché');
    expect(racine().textContent).toContain(
      'Photo prise à 640 m de la position connue de la fiche.',
    );
    expect(racine().textContent).toContain('Position simulée');
    expect(racine().querySelector('a[href="/releves/re_2"]')?.textContent).toContain(
      'Agent terrain',
    );
    const legendes = [...racine().querySelectorAll('figcaption')].map((l) => l.textContent?.trim());
    expect(legendes).toEqual(['Façade actuelle', 'Nouvelle façade']);
    expect(racine().querySelector('#champ-telephone')).toBeNull();
  });

  it('n’envoie que les champs décochés, et dit sur le bouton ce qui change', async () => {
    await ouvrirMiseAJour(miseAJour(), {
      position: { lat: 5.36, lng: -4.01 },
      position_confirmee_le: null,
    });
    expect(caseReprendre('position').checked).toBe(false);
    expect(bouton('Valider et mettre à jour la façade et les horaires')).toBeDefined();

    caseReprendre('horaires').click();
    await stable();
    bouton('Valider et mettre à jour la façade')!.click();
    expect(http.expectOne(`${adresse}/valider`).request.body).toEqual({
      ecarter: ['position', 'horaires'],
    });
  });

  it('ne valide pas si rien n’est coché', async () => {
    await ouvrirMiseAJour(miseAJour(), { position: null, position_confirmee_le: null });
    for (const c of ['facade', 'position', 'horaires']) caseReprendre(c).click();
    await stable();
    expect((bouton('Valider et mettre à jour') as HTMLButtonElement).disabled).toBe(true);
    expect(racine().textContent).toContain('Rien n’est coché');
  });

  it.each([
    ['absente', null, null, 640, true],
    ['approximative, à 100 m', { lat: 5.36, lng: -4.01 }, null, 100, true],
    ['approximative, à 101 m', { lat: 5.36, lng: -4.01 }, null, 101, false],
    ['confirmée sur place', { lat: 5.36, lng: -4.01 }, '2026-12-01T10:00:00Z', 20, false],
  ])('position de la fiche %s', async (_, position, confirmee, ecart, cochee) => {
    const r = miseAJour();
    r.comparaison[1].ecart_m = ecart;
    await ouvrirMiseAJour(r, { position, position_confirmee_le: confirmee });
    expect(caseReprendre('position').checked).toBe(cochee);
  });

  it('laisse la position décochée si la fiche ne se lit pas', async () => {
    await ouvrir(miseAJour());
    http
      .expectOne(`${environment.apiUrl}/admin/pharmacies/ph_marche`)
      .flush(null, { status: 500, statusText: 'Erreur' });
    await stable();
    expect(caseReprendre('position').checked).toBe(false);
  });

  it('reprend tout le relevé d’un agent par défaut', async () => {
    await ouvrir(
      miseAJour({ origine: 'agent', agent: { id: 'us_1', nom: 'Awa' }, appareil: null }),
    );
    expect(caseReprendre('position').checked).toBe(true);
    bouton('Valider et mettre à jour la façade, la position et les horaires')!.click();
    expect(http.expectOne(`${adresse}/valider`).request.body).toEqual({});
  });

  it('compte sur le bouton une adresse ajoutée par l’équipe', async () => {
    await ouvrir(
      miseAJour({ origine: 'agent', agent: { id: 'us_1', nom: 'Awa' }, appareil: null }),
    );
    caseReprendre('horaires').click();
    saisir('champ-adresse', 'Face au marché');
    await stable();
    bouton('Valider et mettre à jour la façade, la position et l’adresse')!.click();
    expect(http.expectOne(`${adresse}/valider`).request.body).toEqual({
      corrections: { adresse: 'Face au marché' },
      ecarter: ['horaires'],
    });
  });

  it('ne propose pas de choix à une API qui ne connaît pas « ecarter »', async () => {
    await ouvrir(miseAJour({ champs_ecartes: undefined, alertes: undefined }));
    expect(caseReprendre('position')).toBeNull();
    expect(bouton('Valider et mettre à jour')).toBeDefined();
  });

  it('montre les horaires jour par jour, seuls les jours changés en évidence', async () => {
    await ouvrirMiseAJour(miseAJour(), { position: null, position_confirmee_le: null });
    const jours = [...racine().querySelectorAll('tbody td:last-child div')];
    expect(jours.map((j) => j.textContent?.trim())).toEqual([
      'Lundi : 08:00 à 20:00',
      'Mardi : fermée',
      'Mercredi : fermée',
      'Jeudi : fermée',
      'Vendredi : fermée',
      'Samedi : 08:00 à 13:00',
      'Dimanche : fermée',
    ]);
    expect(jours.filter((j) => !j.classList.contains('font-normal'))).toHaveLength(1);
  });
});
