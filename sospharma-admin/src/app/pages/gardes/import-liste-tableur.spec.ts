import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import localeFr from '@angular/common/locales/fr';
import { LOCALE_ID, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { TerritoireService } from '../../noyau/territoire.service';
import { BilanListeGardeTableur, LigneImportPharmacie, TourListeGarde } from '../../noyau/types';
import {
  ImportListeTableur,
  PLUSIEURS_VILLES,
  periodeDuNom,
  semaineDeGarde,
} from './import-liste-tableur';

registerLocaleData(localeFr);

const url = `${environment.apiUrl}/admin/listes-garde/import`;

function ligne(
  numero: number,
  action: LigneImportPharmacie['action'],
  nom: string,
): LigneImportPharmacie {
  return {
    ligne: numero,
    nom,
    action,
    pharmacie: action === 'creer' || action === 'ambigue' ? null : { id: `ph_${numero}`, nom },
    methode: action === 'creer' ? null : 'telephone',
    changements: [],
    messages:
      action === 'ambigue' ? ['2 fiches portent ce nom : ph_a, ph_b. Ajoutez la colonne id.'] : [],
    valeurs: {
      adresse: null,
      quartier: null,
      commune: 'Cocody',
      telephone: null,
      telephones: [],
      whatsapp: null,
      position: null,
      h24: null,
      services: [],
      assurances: [],
    },
  };
}

function tour(autres: Partial<TourListeGarde> = {}): TourListeGarde {
  return {
    ville: 'Abidjan',
    tour: null,
    etat: 'cree',
    gardes: 115,
    debut: '2026-10-31T08:00:00Z',
    fin: '2026-11-07T08:00:00Z',
    ...autres,
  };
}

function bilan(autres: Partial<BilanListeGardeTableur> = {}): BilanListeGardeTableur {
  return {
    simulation: true,
    creees: 1,
    mises_a_jour: 1,
    inchangees: 1,
    ambigues: 1,
    erreurs: 0,
    retirees: 0,
    premier_jour: '2026-10-31',
    dernier_jour: '2026-11-06',
    tours: [tour()],
    lignes: [
      ligne(2, 'creer', 'Pharmacie Nouvelle'),
      ligne(3, 'mettre_a_jour', 'Pharmacie de l’Étoile'),
      ligne(4, 'inchangee', 'Pharmacie Latrille'),
      ligne(5, 'ambigue', 'Pharmacie du Marché'),
    ],
    ...autres,
  };
}

describe('ImportListeTableur', () => {
  let fixture: ComponentFixture<ImportListeTableur>;
  let http: HttpTestingController;

  const racine = () => fixture.nativeElement as HTMLElement;
  const texte = () => racine().textContent!.replace(/\s+/g, ' ');
  const bouton = (libelle: string) =>
    [...racine().querySelectorAll('button')].find((b) => b.textContent?.trim() === libelle);

  /** Laisse la réponse simulée traverser firstValueFrom avant d'attendre le rendu. */
  async function stable(): Promise<void> {
    await new Promise((fin) => setTimeout(fin));
    await fixture.whenStable();
  }

  async function cliquer(libelle: string) {
    bouton(libelle)!.click();
    await fixture.whenStable();
    return http.expectOne(url);
  }

  async function repondre(
    requete: ReturnType<HttpTestingController['expectOne']>,
    b: BilanListeGardeTableur,
  ) {
    requete.flush({ success: true, data: b });
    await stable();
  }

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [ImportListeTableur],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOCALE_ID, useValue: 'fr' },
        {
          provide: TerritoireService,
          useValue: {
            villes: signal([{ id: 'vi_abidjan', nom: 'Abidjan' }]),
            charger: () => Promise.resolve(),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ImportListeTableur);
    const page = fixture.componentInstance;
    page['premierJour'] = '2026-10-31';
    page['dernierJour'] = '2026-11-06';
    page['fichier'].set(new File(['nom;telephone\n'], 'garde-semaine.csv', { type: 'text/csv' }));
    fixture.detectChanges();
    await stable();
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('envoie le fichier, la ville et la période en multipart, en simulation', async () => {
    const requete = await cliquer('Simuler');

    const corps = requete.request.body as FormData;
    expect(requete.request.method).toBe('POST');
    expect((corps.get('fichier') as File).name).toBe('garde-semaine.csv');
    expect(corps.get('ville')).toBe('vi_abidjan');
    expect(corps.get('premier_jour')).toBe('2026-10-31');
    expect(corps.get('dernier_jour')).toBe('2026-11-06');
    expect(corps.get('simulation')).toBe('1');
    expect(corps.getAll('exclure[]')).toEqual([]);
    expect(corps.has('texte')).toBe(false);
    await repondre(requete, bilan());
  });

  it('donne le libellé de la liste de garde à chaque action', async () => {
    await repondre(await cliquer('Simuler'), bilan());
    fixture.componentInstance['filtre'].set('toutes');
    await fixture.whenStable();

    const resultats = [...racine().querySelectorAll('tbody tr')].map((tr) =>
      tr.querySelectorAll('td')[3].textContent?.trim(),
    );
    expect(resultats).toEqual(['À créer', 'Reconnue, complétée', 'Reconnue', 'Ambiguë']);
    expect(texte()).toContain('1 à créer · 2 reconnues · 1 ambiguë · 0 erreur');
  });

  it('annonce le brouillon à créer, avec la période et le nombre de gardes', async () => {
    await repondre(await cliquer('Simuler'), bilan());

    expect(texte()).toMatch(
      /Brouillon à créer pour Abidjan, du sam\. 31 oct\. \d\d:00 au sam\. 7 nov\. \d\d:00 : 115 pharmacies de garde\./,
    );
  });

  it('annonce le remplacement du brouillon actuel', async () => {
    await repondre(
      await cliquer('Simuler'),
      bilan({ tours: [tour({ tour: 'tg_1', etat: 'remplace' })] }),
    );

    expect(texte()).toMatch(/Brouillon actuel à remplacer pour Abidjan, du sam\. 31 oct\./);
  });

  it('prévient en ocre qu’un tour déjà publié ne sera pas modifié', async () => {
    await repondre(
      await cliquer('Simuler'),
      bilan({ tours: [tour({ tour: 'tg_1', etat: 'deja_publie', gardes: 0 })] }),
    );

    const phrase = [...racine().querySelectorAll('p')].find((p) =>
      p.textContent?.includes('déjà publié'),
    )!;
    expect(phrase.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Le tour de cette période est déjà publié : il ne sera pas modifié.',
    );
    expect(phrase.className).toContain('text-ocre');
  });

  it('demande une nouvelle simulation après le retrait d’une ligne, qui part dans exclure[]', async () => {
    await repondre(await cliquer('Simuler'), bilan());
    fixture.componentInstance['filtre'].set('toutes');
    await fixture.whenStable();

    const latrille = [...racine().querySelectorAll('tbody tr')][2];
    latrille.querySelector('button')!.click();
    await fixture.whenStable();
    expect(bouton('Importer en brouillon')).toBeUndefined();

    const requete = await cliquer('Simuler à nouveau');
    const corps = requete.request.body as FormData;
    expect(corps.get('simulation')).toBe('1');
    expect(corps.getAll('exclure[]')).toEqual(['4']);
    await repondre(
      requete,
      bilan({
        inchangees: 0,
        retirees: 1,
        lignes: bilan().lignes.map((l) => (l.ligne === 4 ? { ...l, action: 'retiree' } : l)),
      }),
    );

    expect(bouton('Importer en brouillon')).toBeDefined();
    expect(texte()).toContain('1 retirée');
  });

  it('importe en brouillon puis mène à la fiche du tour', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await repondre(await cliquer('Simuler'), bilan());

    const requete = await cliquer('Importer en brouillon');
    expect((requete.request.body as FormData).get('simulation')).toBe('0');
    await repondre(requete, bilan({ simulation: false, tours: [tour({ tour: 'tg_semaine' })] }));

    const lien = [...racine().querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Contrôler et publier le tour'),
    )!;
    expect(lien.getAttribute('href')).toBe('/gardes/tg_semaine');
    expect(texte()).toMatch(/Brouillon créé pour Abidjan/);
  });

  it('n’envoie pas de ville pour une liste de plusieurs villes', async () => {
    fixture.componentInstance['ville'] = PLUSIEURS_VILLES;
    const requete = await cliquer('Simuler');

    expect((requete.request.body as FormData).has('ville')).toBe(false);
    await repondre(requete, bilan());
  });

  it('donne une ligne par ville, puis un lien vers le tour de chacune après l’import', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fixture.componentInstance['ville'] = PLUSIEURS_VILLES;
    const villes = [
      tour({ ville: 'Bouaké', gardes: 8 }),
      tour({ ville: 'Daloa', gardes: 1, etat: 'remplace', tour: 'tg_daloa' }),
      tour({ ville: 'Man', gardes: 0, etat: 'deja_publie', tour: 'tg_man' }),
    ];
    await repondre(await cliquer('Simuler'), bilan({ tours: villes }));

    expect(texte()).toMatch(/Brouillons à créer ou remplacer du sam\. 31 oct\. .*, 3 villes :/);
    expect(texte()).toContain('Bouaké : 8 pharmacies.');
    expect(texte()).toContain('Daloa : 1 pharmacie, remplace le brouillon actuel.');
    const man = [...racine().querySelectorAll('li')].find((li) => li.textContent?.includes('Man'))!;
    expect(man.textContent?.trim()).toBe('Man : tour déjà publié, non modifié.');
    expect(man.className).toContain('text-ocre');

    const requete = await cliquer('Importer en brouillon');
    await repondre(
      requete,
      bilan({
        simulation: false,
        tours: villes.map((t) => ({ ...t, tour: t.tour ?? 'tg_bouake' })),
      }),
    );

    const liens = [...racine().querySelectorAll('a')].map((a) => [
      a.textContent?.trim(),
      a.getAttribute('href'),
    ]);
    expect(liens).toEqual([
      ['Bouaké', '/gardes/tg_bouake'],
      ['Daloa', '/gardes/tg_daloa'],
      ['Man (déjà publié)', '/gardes/tg_man'],
    ]);
  });

  it('corrige une ville mal écrite et crée une ville inconnue, puis simule à nouveau', async () => {
    const territoire = TestBed.inject(TerritoireService);
    Object.assign(territoire, {
      catalogue: () => Promise.resolve([{ nom: 'Oumé', centre: { lat: 6.3824, lng: -5.4176 } }]),
      creerVille: vi.fn(() => Promise.resolve({ id: 'vi_oume', nom: 'Oumé' })),
    });
    HTMLDialogElement.prototype.showModal ??= () => undefined;
    HTMLDialogElement.prototype.close ??= () => undefined;
    fixture.componentInstance['ville'] = PLUSIEURS_VILLES;
    const oume = { nom: 'OUMÉ', lignes: 2, suggestion: null };
    await repondre(
      await cliquer('Simuler'),
      bilan({
        villes_inconnues: [{ nom: 'Yamoussokro', lignes: 1, suggestion: 'Yamoussoukro' }, oume],
      }),
    );
    expect(texte()).toContain('2 villes inconnues');
    expect(texte()).toMatch(/Vouliez-vous dire Yamoussoukro\s\?/);

    const corrigee = await cliquer('Remplacer par Yamoussoukro');
    const corps = corrigee.request.body as FormData;
    expect(corps.get('simulation')).toBe('1');
    expect(corps.get('remplacer_villes[0][de]')).toBe('Yamoussokro');
    expect(corps.get('remplacer_villes[0][par]')).toBe('Yamoussoukro');
    await repondre(corrigee, bilan({ villes_inconnues: [oume] }));
    expect(texte()).toMatch(/« Yamoussokro » est lu comme Yamoussoukro\./);

    bouton('Créer la ville')!.click();
    await stable();
    await stable();
    expect(racine().querySelector<HTMLInputElement>('#ville-longitude')!.value).toBe('-5.4176');
    racine().querySelector<HTMLButtonElement>('app-formulaire-ville [type=submit]')!.click();
    await stable();
    const finale = http.expectOne(url);
    expect(territoire.creerVille).toHaveBeenCalledOnce();
    await repondre(finale, bilan({ villes_inconnues: [] }));
    expect(texte()).toContain('Oumé est créée');
  });

  it('affiche les erreurs 422 sous leur champ', async () => {
    const requete = await cliquer('Simuler');
    requete.flush(
      {
        success: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Les données envoyées sont invalides.',
          details: {
            dernier_jour: ['Le dernier jour doit suivre le premier.'],
            'exclure.0': ['Numéro de ligne invalide.'],
          },
        },
      },
      { status: 422, statusText: 'Unprocessable Content' },
    );
    await stable();

    const champ = racine().querySelector<HTMLInputElement>('#tableur-dernier-jour')!;
    expect(champ.getAttribute('aria-invalid')).toBe('true');
    expect(
      racine().querySelector(`#${champ.getAttribute('aria-describedby')}`)?.textContent,
    ).toContain('Le dernier jour doit suivre le premier.');
    expect(racine().querySelector('.erreur')?.textContent).toContain('Numéro de ligne invalide.');
  });
});

describe('semaineDeGarde', () => {
  it('propose le samedi qui vient et le vendredi suivant', () => {
    expect(semaineDeGarde(new Date(2026, 10, 15))).toEqual({
      premierJour: '2026-11-21',
      dernierJour: '2026-11-27',
    });
  });

  it('garde le jour même un samedi, y compris en fin de mois', () => {
    expect(semaineDeGarde(new Date(2026, 9, 31))).toEqual({
      premierJour: '2026-10-31',
      dernierJour: '2026-11-06',
    });
  });
});

describe('periodeDuNom', () => {
  const aujourdhui = new Date(2026, 11, 19);

  it('lit la période du fichier de l’intérieur importé le 14 décembre', () => {
    expect(periodeDuNom('pharmacies_interieur_12-18_decembre_2026.csv', aujourdhui)).toEqual({
      premierJour: '2026-12-12',
      dernierJour: '2026-12-18',
    });
  });

  it('accepte « du … au … », les accents et l’année manquante', () => {
    expect(periodeDuNom('Garde du 19 au 25 Décembre.csv', aujourdhui)).toEqual({
      premierJour: '2026-12-19',
      dernierJour: '2026-12-25',
    });
  });

  it('met le premier jour dans le mois d’avant quand la semaine change de mois', () => {
    expect(periodeDuNom('garde_26-01_janvier_2027.csv', aujourdhui)).toEqual({
      premierJour: '2026-12-26',
      dernierJour: '2027-01-01',
    });
  });

  it('lit un mois à chaque bout, l’année étant celle du dernier jour', () => {
    const attendu = { premierJour: '2026-12-26', dernierJour: '2027-01-01' };
    for (const nom of [
      'pharmacies_interieur_26-decembre_01-janvier_2027.csv',
      'Garde du 26 décembre au 1er janvier 2027.csv',
      'garde_26-decembre-2026_01-janvier-2027.csv',
      'garde du 26 décembre au 1 janvier.csv',
      'garde_26-01_janvier.csv',
    ])
      expect(periodeDuNom(nom, aujourdhui), nom).toEqual(attendu);
    expect(periodeDuNom('garde_28-novembre_04-decembre_2026.csv', aujourdhui)).toEqual({
      premierJour: '2026-11-28',
      dernierJour: '2026-12-04',
    });
  });

  it('ne devine rien sans mois, ni pour un jour qui n’existe pas', () => {
    expect(periodeDuNom('garde-semaine.csv', aujourdhui)).toBeNull();
    expect(periodeDuNom('liste_2026-12-19.csv', aujourdhui)).toBeNull();
    expect(periodeDuNom('garde_25-31_avril.csv', aujourdhui)).toBeNull();
  });
});

describe('ImportListeTableur, dates et nom du fichier', () => {
  let fixture: ComponentFixture<ImportListeTableur>;
  const texte = () => (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 19, 10));
    TestBed.configureTestingModule({
      imports: [ImportListeTableur],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOCALE_ID, useValue: 'fr' },
        {
          provide: TerritoireService,
          useValue: {
            villes: signal([{ id: 'vi_abidjan', nom: 'Abidjan' }]),
            charger: () => Promise.resolve(),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(ImportListeTableur);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function choisirFichier(nom: string): Promise<void> {
    const entree = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      'input[type=file]',
    )!;
    Object.defineProperty(entree, 'files', {
      value: [new File(['nom\n'], nom)],
      configurable: true,
    });
    entree.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it('reprend les dates du nom et prévient quand la période est terminée', async () => {
    await choisirFichier('pharmacies_interieur_12-18_decembre_2026.csv');
    const page = fixture.componentInstance;

    expect([page['premierJour'], page['dernierJour']]).toEqual(['2026-12-12', '2026-12-18']);
    expect(texte()).toContain('Dates reprises du nom du fichier.');
    expect(texte()).toContain('Cette période est déjà terminée');
  });

  it('signale en ocre des dates changées à la main qui ne suivent plus le nom', async () => {
    await choisirFichier('garde_19-25_decembre_2026.csv');
    expect(texte()).not.toContain('déjà terminée');

    fixture.componentInstance['premierJour'] = '2026-12-26';
    fixture.componentInstance['dernierJour'] = '2027-01-01';
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();

    const alerte = [...(fixture.nativeElement as HTMLElement).querySelectorAll('p')].find((p) =>
      p.textContent?.includes('Le nom du fichier indique'),
    )!;
    expect(alerte.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Le nom du fichier indique du samedi 19 décembre au vendredi 25 décembre. Vérifiez le premier et le dernier jour.',
    );
    expect(alerte.className).toContain('text-ocre');
  });

  it('garde la semaine proposée quand le nom ne donne pas de période', async () => {
    await choisirFichier('garde-semaine.csv');
    expect(fixture.componentInstance['premierJour']).toBe('2026-12-19');
    expect(texte()).not.toContain('Dates reprises');
  });
});

describe('ImportListeTableur, publication de tous les tours', () => {
  let fixture: ComponentFixture<ImportListeTableur>;
  let http: HttpTestingController;
  const racine = () => fixture.nativeElement as HTMLElement;
  const texte = () => racine().textContent!.replace(/\s+/g, ' ');
  const bouton = (debut: string) =>
    [...racine().querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(debut));
  const urlImport = `${environment.apiUrl}/admin/listes-garde/import`;
  const urlPublier = (tour: string) => `${environment.apiUrl}/admin/tours-garde/${tour}/publier`;

  async function stable(): Promise<void> {
    await new Promise((fin) => setTimeout(fin));
    await fixture.whenStable();
  }

  const villes = [
    tour({ ville: 'Bouaké', gardes: 9, tour: 'tg_bouake' }),
    tour({ ville: 'Man', gardes: 4, etat: 'remplace', tour: 'tg_man' }),
    tour({ ville: 'Korhogo', gardes: 0, etat: 'deja_publie', tour: 'tg_korhogo' }),
  ];

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [ImportListeTableur],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOCALE_ID, useValue: 'fr' },
        {
          provide: TerritoireService,
          useValue: {
            villes: signal([{ id: 'vi_abidjan', nom: 'Abidjan' }]),
            charger: () => Promise.resolve(),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ImportListeTableur);
    const page = fixture.componentInstance;
    page['ville'] = PLUSIEURS_VILLES;
    page['premierJour'] = '2026-10-31';
    page['dernierJour'] = '2026-11-06';
    page['fichier'].set(new File(['nom\n'], 'interieur.csv', { type: 'text/csv' }));
    fixture.detectChanges();
    await stable();

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    bouton('Simuler')!.click();
    await fixture.whenStable();
    http.expectOne(urlImport).flush({ success: true, data: bilan({ tours: villes }) });
    await stable();
    bouton('Importer en brouillon')!.click();
    await fixture.whenStable();
    http
      .expectOne(urlImport)
      .flush({ success: true, data: bilan({ simulation: false, tours: villes }) });
    await stable();
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('publie les brouillons un par un, garde les refusés en ocre avec la cause', async () => {
    // Korhogo était déjà publié : seuls Bouaké et Man sont à publier.
    expect(bouton('Publier les 2 tours')).toBeDefined();
    bouton('Publier les 2 tours')!.click();
    expect(window.confirm).toHaveBeenLastCalledWith(
      expect.stringMatching(
        /^Publier les 2 tours du sam\. 31 oct\. .* L’app les affichera aussitôt\.$/,
      ),
    );

    await stable();
    http.expectOne(urlPublier('tg_bouake')).flush({ success: true, data: { id: 'tg_bouake' } });
    await stable();
    http.expectOne(urlPublier('tg_man')).flush(
      {
        success: false,
        error: {
          code: 'CONFLICT',
          message: 'Ce tour de garde chevauche un tour déjà publié.',
          details: {
            tours: ['Chevauche le tour publié du 31/10/2026 08:00 au 07/11/2026 08:00 (UTC).'],
          },
        },
      },
      { status: 409, statusText: 'Conflict' },
    );
    await stable();

    expect(texte()).toContain(
      '1 tour publié · 1 resté en brouillon · 1 déjà publié. Ouvrez chaque tour en ocre pour le corriger.',
    );
    const lignes = [...racine().querySelectorAll('li')]
      .slice(-3)
      .map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
    expect(lignes).toEqual([
      'Bouaké : publié.',
      'Man : resté en brouillon. Chevauche le tour publié du 31/10/2026 08:00 au 07/11/2026 08:00 (UTC).',
      'Korhogo : déjà publié, non modifié.',
    ]);
    // La dernière ligne « Man » : celle du résultat, sous le résumé de l'import.
    const man = [...racine().querySelectorAll('li')]
      .filter((li) => li.textContent?.includes('Man'))
      .at(-1)!;
    expect(man.className).toContain('text-ocre');
    expect(man.querySelector('a')?.getAttribute('href')).toBe('/gardes/tg_man');
    expect(bouton('Publier les')).toBeUndefined();
  });

  it('ne publie rien si la confirmation est refusée', async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    bouton('Publier les 2 tours')!.click();
    await stable();
    http.expectNone((r) => r.url.endsWith('/publier'));
    expect(bouton('Publier les 2 tours')).toBeDefined();
  });
});
