import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import localeFr from '@angular/common/locales/fr';
import { LOCALE_ID, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { environment } from '../../../environments/environment';
import { SessionService } from '../../noyau/session.service';
import { TerritoireService } from '../../noyau/territoire.service';
import { CompteursGardes, GardeAdmin } from '../../noyau/types';
import {
  avecPremier,
  DeGarde,
  deVille,
  grouper,
  lignePharmacie,
  repere,
  texteWhatsapp,
} from './de-garde';

registerLocaleData(localeFr);

const url = `${environment.apiUrl}/admin/gardes`;

function garde(
  nom: string,
  ville: [string, string],
  autres: Partial<GardeAdmin['pharmacie']> = {},
  confirmee: string | null = null,
): GardeAdmin {
  return {
    id: `ga_${nom}`,
    debut: '2026-12-19T08:00:00Z',
    fin: '2026-12-26T08:00:00Z',
    confirmee_le: confirmee,
    tour: { id: 'tg_1', debut: '2026-12-19T08:00:00Z', fin: '2026-12-26T08:00:00Z' },
    ville: { id: ville[0], nom: ville[1] },
    pharmacie: {
      id: `ph_${nom}`,
      nom,
      adresse: null,
      quartier: null,
      commune: null,
      telephones: [{ numero: '+2252731600837', principal: true, whatsapp: false }],
      position: 'a_confirmer',
      position_confirmee_le: null,
      ...autres,
    },
  };
}

const BOUAKE: [string, string] = ['vi_bke', 'Bouaké'];
const KORHOGO: [string, string] = ['vi_kgo', 'Korhogo'];

const COMPTEURS: CompteursGardes = {
  toutes: 3,
  villes: 2,
  par_ville: { vi_bke: 2, vi_kgo: 1 },
  non_confirmees: 2,
  position_a_confirmer: 3,
  un_numero: 1,
};

const GARDES = [
  garde(
    'Pharmacie Air France',
    BOUAKE,
    {
      adresse: 'Face au foyer féminin',
      quartier: 'Air France',
      telephones: [
        { numero: '+2252733778157', principal: true, whatsapp: false },
        { numero: '+2250757143821', principal: false, whatsapp: true },
      ],
      position: 'relevee',
    },
    '2026-12-18T21:40:00Z',
  ),
  garde('Pharmacie de la Cité', BOUAKE, { adresse: 'Immeuble Fanny', position: 'approximative' }),
  garde('Pharmacie Principale', KORHOGO, { telephones: [] }),
];

describe('DeGarde', () => {
  let fixture: ComponentFixture<DeGarde>;
  let http: HttpTestingController;
  const racine = () => fixture.nativeElement as HTMLElement;
  const texte = () => racine().textContent!.replace(/\s+/g, ' ');
  const bouton = (debut: string) =>
    [...racine().querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(debut))!;

  async function stable(): Promise<void> {
    await new Promise((fin) => setTimeout(fin));
    await fixture.whenStable();
  }

  function attendre(): TestRequest {
    return http.expectOne((r) => r.url === url);
  }

  async function repondre(
    req: TestRequest,
    gardes = GARDES,
    total = 3,
    page = 1,
    compteurs = COMPTEURS,
  ) {
    req.flush({
      success: true,
      data: gardes,
      meta: {
        pagination: { page, per_page: 12, total, last_page: Math.ceil(total / 12) || 1 },
        compteurs,
      },
    });
    await stable();
  }

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [DeGarde],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOCALE_ID, useValue: 'fr' },
        { provide: SessionService, useValue: { estAdmin: () => true } },
        {
          provide: TerritoireService,
          useValue: {
            villes: signal([
              { id: 'vi_bke', nom: 'Bouaké' },
              { id: 'vi_kgo', nom: 'Korhogo' },
            ]),
            charger: () => Promise.resolve(),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DeGarde);
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it('demande les gardes en cours, 48 par page, puis montre les cartes par ville', async () => {
    const req = attendre();
    expect(req.request.params.get('per_page')).toBe('48');
    expect(req.request.params.get('page')).toBe('1');
    expect(req.request.params.has('instant')).toBe(true);
    expect(req.request.params.has('filter[etat]')).toBe(false);
    await repondre(req);

    const titres = [...racine().querySelectorAll('h2')].map((h) => h.textContent?.trim());
    expect(titres).toEqual(['Bouaké', 'Korhogo']);
    expect(texte()).toContain('2 pharmacies');
    expect(bouton('Toutes').textContent?.trim()).toBe('Toutes · 3');
    expect(texte()).toMatch(
      /Tour du samedi 19 décembre \d\d:00 au samedi 26 décembre \d\d:00 · 2 villes/,
    );
  });

  it('donne à chaque carte ses numéros, son repère et ce qui reste à vérifier', async () => {
    await repondre(attendre());
    const [airFrance, cite, principale] = [...racine().querySelectorAll('article')];

    expect(airFrance.textContent).toContain('Face au foyer féminin · Air France');
    const liens = [...airFrance.querySelectorAll('a[href^="tel:"]')].map((a) => [
      a.getAttribute('href'),
      a.textContent?.trim(),
    ]);
    expect(liens).toEqual([
      ['tel:+2252733778157', '27 33 77 81 57'],
      ['tel:+2250757143821', '07 57 14 38 21'],
    ]);
    expect(airFrance.textContent).toContain('WhatsApp');
    expect(airFrance.textContent).toMatch(/Confirmée le 18 déc\. \d\d:40/);
    // Position relevée : rien à signaler.
    expect(airFrance.textContent).not.toContain('Position');
    expect(airFrance.textContent).not.toContain('24');

    expect(cite.textContent?.replace(/\s+/g, ' ')).toContain(
      'Pas encore confirmée · Position approximative',
    );
    expect(cite.textContent).not.toContain('Ouvrir la fiche');

    expect(principale.textContent).toContain('Repère à relever');
    expect(principale.textContent).toContain('Aucun numéro');
    expect(principale.textContent).toContain('Position à confirmer');
  });

  it('filtre par état avec le nombre de chaque puce, et revient à la page 1', async () => {
    await repondre(attendre());
    expect(bouton('Non confirmées').textContent?.trim()).toBe('Non confirmées · 2');

    bouton('Non confirmées').click();
    await fixture.whenStable();
    const req = attendre();
    expect(req.request.params.get('filter[etat]')).toBe('non_confirmees');
    expect(req.request.params.get('page')).toBe('1');
    await repondre(req, GARDES.slice(1), 2, 1, {
      ...COMPTEURS,
      par_ville_filtre: { vi_bke: 1, vi_kgo: 1 },
    });
    expect(bouton('Non confirmées').getAttribute('aria-pressed')).toBe('true');
    // L'en-tête de ville ne contredit pas les cartes : 1 carte sur 2 à Bouaké.
    expect(racine().querySelector('section')?.textContent).toMatch(/Bouaké\s+1 sur 2/);
    expect(TestBed.inject(Router).url).toBe('/?etat=non_confirmees');
  });

  it('en cas d’erreur, ne laisse aucune carte d’une autre période et propose de réessayer', async () => {
    await repondre(attendre());
    bouton('Semaine passée').click();
    await fixture.whenStable();
    attendre().flush(
      { success: false, error: { code: 'SERVER_ERROR', message: 'Erreur du serveur.' } },
      { status: 500, statusText: 'Server Error' },
    );
    await stable();
    expect(racine().querySelectorAll('article').length).toBe(0);
    expect(texte()).not.toContain('Tour du');

    bouton('Réessayer').click();
    await fixture.whenStable();
    await repondre(attendre());
    expect(racine().querySelectorAll('article').length).toBe(3);
  });

  it('cherche après une pause de frappe, à partir de 2 caractères', async () => {
    await repondre(attendre());
    vi.useFakeTimers();
    const champ = racine().querySelector<HTMLInputElement>('input[type=search]')!;

    champ.value = 'a';
    champ.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(400);
    http.expectNone((r) => r.url === url);

    champ.value = 'air';
    champ.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(400);
    vi.useRealTimers();
    const req = attendre();
    expect(req.request.params.get('q')).toBe('air');
    await repondre(req, GARDES.slice(0, 1), 1);
  });

  it('demande la semaine passée une semaine plus tôt', async () => {
    const premiere = attendre();
    const maintenant = Date.parse(premiere.request.params.get('instant')!);
    await repondre(premiere);

    bouton('Semaine passée').click();
    await fixture.whenStable();
    const req = attendre();
    const ecart = maintenant - Date.parse(req.request.params.get('instant')!);
    expect(Math.round(ecart / 3_600_000)).toBe(7 * 24);
    await repondre(req, [], 0);
  });

  it('pagine et change la taille de page', async () => {
    await repondre(attendre(), GARDES, 30);
    expect(texte()).toContain('1–12 sur 30');

    racine().querySelector<HTMLButtonElement>('button[aria-label="Page suivante"]')!.click();
    await fixture.whenStable();
    const suivante = attendre();
    expect(suivante.request.params.get('page')).toBe('2');
    await repondre(suivante, GARDES, 30, 2);

    const taille = racine().querySelector<HTMLSelectElement>('select[name=par_page]')!;
    taille.value = taille.options[0].value;
    taille.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    const req = attendre();
    expect(req.request.params.get('per_page')).toBe('24');
    expect(req.request.params.get('page')).toBe('1');
    await repondre(req, GARDES, 30);
  });

  it('sans tour publié : le dit et mène aux tours ; avec filtres : propose de les effacer', async () => {
    await repondre(attendre(), [], 0, 1, { ...COMPTEURS, toutes: 0, villes: 0, par_ville: {} });
    expect(texte()).toContain('Aucun tour publié ne couvre cette date.');
    expect(texte()).toMatch(/Aucun tour publié le \S+ \d+(er)? \S+/);

    bouton('Position à confirmer').click();
    await fixture.whenStable();
    await repondre(attendre(), [], 0, 1, { ...COMPTEURS, toutes: 0, villes: 0, par_ville: {} });
    expect(texte()).toContain('Aucune pharmacie de garde ne correspond à ces filtres.');

    bouton('Effacer les filtres').click();
    await fixture.whenStable();
    const req = attendre();
    expect(req.request.params.has('filter[etat]')).toBe(false);
    await repondre(req);
  });

  it('copie toute la liste de la période pour WhatsApp, sans le filtre d’état ni la recherche', async () => {
    const ecrire = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: ecrire },
      configurable: true,
    });
    await repondre(attendre());
    bouton('Un seul numéro').click();
    await fixture.whenStable();
    await repondre(attendre(), GARDES.slice(2), 1);

    bouton('Copier toute la liste pour WhatsApp').click();
    await fixture.whenStable();
    expect(bouton('Copie en cours…')).toBeDefined();
    const req = attendre();
    expect(req.request.params.get('per_page')).toBe('100');
    expect(req.request.params.has('filter[etat]')).toBe(false);
    expect(req.request.params.has('q')).toBe(false);
    await repondre(req);

    expect(ecrire).toHaveBeenCalledTimes(1);
    expect(ecrire.mock.calls[0][0]).toMatch(/^Pharmacies de garde du samedi 19 décembre/);
    expect(ecrire.mock.calls[0][0]).toContain(
      '*BOUAKÉ*\nPharmacie Air France · 27 33 77 81 57 / 07 57 14 38 21 · Face au foyer féminin · Air France',
    );
    expect(bouton('Liste copiée')).toBeDefined();
    expect(texte()).toContain('Liste copiée pour WhatsApp.');
  });

  it('lit Abidjan par commune, avec « (suite) » quand la page commence au milieu', async () => {
    const ABJ: [string, string] = ['vi_abj', 'Abidjan'];
    const gardes = [
      garde('Pharmacie Bethel', ABJ, { commune: 'Cocody', adresse: 'Riviera 2' }),
      garde('Pharmacie Elim', ABJ, { commune: 'Cocody' }),
      garde('Pharmacie du Port', ABJ, { commune: 'Treichville', adresse: 'Rue 12' }),
    ];
    const req = attendre();
    req.flush({
      success: true,
      data: gardes,
      meta: {
        pagination: { page: 2, per_page: 48, total: 121, last_page: 3 },
        compteurs: {
          ...COMPTEURS,
          par_ville: { vi_abj: 121 },
          par_commune: { vi_abj: { Cocody: 22, Treichville: 6 } },
        },
        precedent: { ville: 'vi_abj', commune: 'Cocody' },
      },
    });
    await stable();

    expect(racine().querySelector('h2')?.textContent?.trim()).toBe('Abidjan (suite)');
    const communes = [...racine().querySelectorAll('section h3')].map((h) =>
      h.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(communes).toEqual(['Cocody (suite) · 22', 'Treichville · 6']);
    // La commune n'est pas répétée dans le repère sous son sous-titre.
    expect(racine().querySelector('article')?.textContent).toContain('Riviera 2');
    expect(racine().querySelector('article')?.textContent).not.toContain('Riviera 2 · Cocody');
  });

  it('nomme la ville dans le bouton de copie quand une ville est choisie', async () => {
    await repondre(attendre());
    const ville = racine().querySelector<HTMLInputElement>('#de-garde-ville')!;
    ville.value = 'bouake';
    ville.dispatchEvent(new Event('input'));
    ville.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await fixture.whenStable();
    await repondre(attendre(), GARDES.slice(0, 2), 2);
    expect(bouton('Copier la liste de Bouaké pour WhatsApp')).toBeDefined();
  });
});

describe('DeGarde, filtres repris de l’adresse', () => {
  it('relit période, état, taille et page au retour d’une fiche', async () => {
    TestBed.configureTestingModule({
      imports: [DeGarde],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOCALE_ID, useValue: 'fr' },
        { provide: SessionService, useValue: { estAdmin: () => true } },
        {
          provide: TerritoireService,
          useValue: { villes: signal([]), charger: () => Promise.resolve() },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap({
                periode: 'passee',
                etat: 'non_confirmees',
                par_page: '96',
                page: '3',
                q: 'air',
              }),
            },
          },
        },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(DeGarde);
    fixture.detectChanges();
    const req = http.expectOne((r) => r.url === url);
    expect(req.request.params.get('filter[etat]')).toBe('non_confirmees');
    expect(req.request.params.get('per_page')).toBe('96');
    expect(req.request.params.get('page')).toBe('3');
    expect(req.request.params.get('q')).toBe('air');
    const ecart = Date.now() - Date.parse(req.request.params.get('instant')!);
    expect(Math.round(ecart / 3_600_000)).toBe(7 * 24);
    req.flush({
      success: true,
      data: [],
      meta: { pagination: { page: 3, per_page: 48, total: 0, last_page: 1 } },
    });
    http.verify();
  });
});

describe('repère, regroupement et texte', () => {
  it('ne répète pas un quartier déjà dans l’adresse', () => {
    expect(
      repere({
        ...GARDES[0].pharmacie,
        adresse: 'Quartier Air France, face au foyer',
        quartier: 'Air France',
        commune: 'Bouaké',
      }),
    ).toBe('Quartier Air France, face au foyer · Bouaké');
  });

  it('regroupe par ville dans l’ordre reçu', () => {
    expect(grouper(GARDES).map((g) => [g.ville, g.gardes.length])).toEqual([
      ['Bouaké', 2],
      ['Korhogo', 1],
    ]);
  });

  it('écrit une ligne sans numéro ni repère vides', () => {
    expect(lignePharmacie(GARDES[2].pharmacie)).toBe('Pharmacie Principale');
    expect(texteWhatsapp(GARDES.slice(2), () => 'du lundi')).toBe(
      'Pharmacies de garde du lundi\n\n*KORHOGO*\nPharmacie Principale',
    );
  });

  it('met les communes en italique dans WhatsApp quand la ville en a plusieurs', () => {
    const ABJ: [string, string] = ['vi_abj', 'Abidjan'];
    const texte = texteWhatsapp(
      [
        garde('Pharmacie Bethel', ABJ, { commune: 'Cocody', adresse: 'Riviera 2', telephones: [] }),
        garde('Pharmacie du Port', ABJ, { commune: 'Treichville', telephones: [] }),
        garde('Pharmacie Principale', KORHOGO, { commune: 'Korhogo', telephones: [] }),
      ],
      () => 'du samedi',
    );
    expect(texte).toBe(
      'Pharmacies de garde du samedi\n\n*ABIDJAN*\n\n_Cocody_\nPharmacie Bethel · Riviera 2\n\n' +
        '_Treichville_\nPharmacie du Port\n\n*KORHOGO*\nPharmacie Principale · Korhogo',
    );
  });

  it('date chaque ville à part quand un tour est décalé', () => {
    const decale = {
      ...GARDES[2],
      tour: { id: 'tg_2', debut: '2026-12-12T08:00:00Z', fin: '2026-12-19T08:00:00Z' },
    };
    const texte = texteWhatsapp([GARDES[0], decale], (d) => `du ${d.slice(8, 10)}`);
    expect(texte).toBe(
      'Pharmacies de garde\n\n*BOUAKÉ* · du 19\n' +
        lignePharmacie(GARDES[0].pharmacie) +
        '\n\n*KORHOGO* · du 12\nPharmacie Principale',
    );
  });

  it('écrit « 1er » et « d’Abidjan »', () => {
    expect(avecPremier('lundi 1 février 08:00')).toBe('lundi 1er février 08:00');
    expect(avecPremier('lundi 11 février')).toBe('lundi 11 février');
    expect(avecPremier('1 févr. 09:06')).toBe('1er févr. 09:06');
    expect(deVille('Abidjan')).toBe('d’Abidjan');
    expect(deVille('Bouaké')).toBe('de Bouaké');
  });
});
