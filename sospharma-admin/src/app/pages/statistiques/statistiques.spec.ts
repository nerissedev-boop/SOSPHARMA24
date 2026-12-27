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
import { environment } from '../../../environments/environment';
import { TerritoireService } from '../../noyau/territoire.service';
import { StatistiquesUtilisateurs } from '../../noyau/types';
import { tracer } from './courbe-actifs';
import { Statistiques, bornes, jourUtc } from './statistiques';

registerLocaleData(localeFr);

const chemin = `${environment.apiUrl}/admin/statistiques/utilisateurs`;

function reponse(modif: Partial<StatistiquesUtilisateurs> = {}): StatistiquesUtilisateurs {
  return {
    periode: { du: '2026-12-10', au: jourUtc(new Date()), regroupement: 'jour' },
    totaux: {
      installations: 1234,
      actifs_jour: 80,
      actifs_7_jours: 300,
      actifs_30_jours: 700,
      par_plateforme: { android: 1100, ios: 120, inconnue: 14 },
    },
    series: [
      { debut: '2026-12-10', installations: 12, actifs: 75, actifs_android: 70, actifs_ios: 5 },
      { debut: '2026-12-11', installations: 3, actifs: 64, actifs_android: 60, actifs_ios: 4 },
      { debut: '2026-12-12', installations: 1, actifs: 80, actifs_android: 74, actifs_ios: 6 },
    ],
    ...modif,
  };
}

describe('bornes et tracer', () => {
  const samedi = new Date('2026-12-12T23:30:00Z');

  it('30 et 90 jours comptent aujourd’hui ; 12 mois partent du 1er du mois, 11 mois avant', () => {
    expect(bornes('30j', samedi)).toEqual({ du: '2026-11-13', au: '2026-12-12' });
    expect(bornes('90j', samedi).du).toBe('2026-09-14');
    expect(bornes('12m', samedi).du).toBe('2026-01-01');
  });

  it('compte en jours UTC, même quand le navigateur est déjà au lendemain', () => {
    // 00:30 le 13 à Paris (UTC+1) : il est encore 23:30 le 12 à Abidjan.
    const minuitPasseAParis = new Date('2026-12-13T00:30:00+01:00');
    expect(bornes('30j', minuitPasseAParis)).toEqual({ du: '2026-11-13', au: '2026-12-12' });
    // Et l'inverse : 20:00 le 31 déc. à Los Angeles, déjà le 1er janv. en UTC.
    const soirALosAngeles = new Date('2026-12-31T20:00:00-08:00');
    expect(bornes('12m', soirALosAngeles)).toEqual({ du: '2026-02-01', au: '2027-01-01' });
  });

  it('place le maximum en haut et zéro en bas, de gauche à droite', () => {
    expect(tracer([0, 50, 100], 600, 160)).toBe('0,158 300,80 600,2');
  });

  it('une période sans aucun actif reste sur la ligne du bas', () => {
    expect(tracer([0, 0], 600, 160)).toBe('0,158 600,158');
  });
});

describe('Statistiques', () => {
  let fixture: ComponentFixture<Statistiques>;
  let http: HttpTestingController;

  async function stable(): Promise<void> {
    await new Promise((fin) => setTimeout(fin));
    await fixture.whenStable();
  }

  const racine = () => fixture.nativeElement as HTMLElement;
  /** Texte visible, espaces insécables (séparateur de milliers en français) ramenés à des espaces. */
  const texte = (el: Element | null = racine()) =>
    (el?.textContent ?? '').replace(/[\s  ]+/g, ' ').trim();
  const attendue = () => http.expectOne((r) => r.url === chemin);

  async function choisir(id: string, valeur: string): Promise<void> {
    const champ = racine().querySelector(`#${id}`) as HTMLSelectElement | HTMLInputElement;
    champ.value = valeur;
    champ.dispatchEvent(new Event(champ instanceof HTMLSelectElement ? 'change' : 'input'));
    if (champ instanceof HTMLInputElement) champ.dispatchEvent(new Event('change'));
    if (champ.getAttribute('role') === 'combobox') champ.dispatchEvent(new Event('blur'));
    await stable();
  }

  async function repondre(req: TestRequest, donnees = reponse()): Promise<void> {
    req.flush({ success: true, data: donnees });
    await stable();
  }

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [Statistiques],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOCALE_ID, useValue: 'fr' },
        {
          provide: TerritoireService,
          useValue: {
            villes: signal([{ id: 'vi_abj', nom: 'Abidjan' }]),
            charger: () => Promise.resolve(),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Statistiques);
    fixture.detectChanges();
    await stable();
  });

  afterEach(() => http.verify());

  it('demande les 30 derniers jours par jour, sans ville', async () => {
    const { du, au } = bornes('30j', new Date());
    const req = attendue();

    expect(req.request.params.keys().sort()).toEqual(['au', 'du', 'regroupement']);
    expect(req.request.params.get('du')).toBe(du);
    expect(req.request.params.get('au')).toBe(au);
    expect(req.request.params.get('regroupement')).toBe('jour');
    await repondre(req);
  });

  it('résume en une phrase, sans tuiles, et détaille les plateformes', async () => {
    await repondre(attendue());

    expect(texte()).toContain(
      '1 234 installations · 80 actifs aujourd’hui · 300 sur 7 jours · 700 sur 30 jours',
    );
    expect(texte()).toContain(
      'Installations : 1 100 Android · 120 iOS · 14 sans plateforme connue',
    );
  });

  it('dit le jour de fin quand ce n’est pas aujourd’hui, et accorde au singulier', async () => {
    const donnees = reponse();
    donnees.periode = { du: '2026-11-01', au: '2026-11-30', regroupement: 'jour' };
    donnees.totaux = { ...donnees.totaux, installations: 1, actifs_jour: 1 };
    await repondre(attendue(), donnees);

    expect(texte()).toContain('1 installation · 1 actif le 30 nov. 2026 ·');
  });

  it('tableau : une ligne par période, compteurs à droite', async () => {
    await repondre(attendue());

    const lignes = [...racine().querySelectorAll('tbody tr')];
    expect(lignes).toHaveLength(3);
    const cellules = [...lignes[2].querySelectorAll('td')];
    expect(cellules.map((c) => texte(c))).toEqual(['sam. 12 déc. 2026', '1', '80', '74', '6']);
    expect(cellules.slice(1).every((c) => c.classList.contains('text-right'))).toBe(true);
  });

  it('trace la courbe des actifs, décrite pour les lecteurs d’écran', async () => {
    await repondre(attendue());

    const svg = racine().querySelector('svg[role="img"]')!;
    expect(svg.querySelector('polyline')?.getAttribute('points')?.split(' ')).toHaveLength(3);
    expect(texte(svg.querySelector('title'))).toBe('Actifs par jour');
    expect(texte(svg.querySelector('desc'))).toBe(
      'De 64 à 80 actifs, 80 sur la dernière période. Le détail est dans le tableau.',
    );
  });

  it('12 derniers mois : regroupe par mois et libelle les lignes en mois', async () => {
    await repondre(attendue());
    await choisir('periode', '12m');

    const req = attendue();
    expect(req.request.params.get('regroupement')).toBe('mois');
    expect(req.request.params.get('du')).toBe(bornes('12m', new Date()).du);
    await repondre(
      req,
      reponse({
        periode: { du: '2026-01-01', au: jourUtc(new Date()), regroupement: 'mois' },
        series: [
          {
            debut: '2026-11-01',
            installations: 40,
            actifs: 500,
            actifs_android: 450,
            actifs_ios: 50,
          },
          {
            debut: '2026-12-01',
            installations: 16,
            actifs: 700,
            actifs_android: 640,
            actifs_ios: 60,
          },
        ],
      }),
    );

    expect(texte(racine().querySelector('tbody tr td'))).toBe('novembre 2026');
    expect(texte(racine().querySelector('h2'))).toBe('Actifs par mois');
  });

  it('une réponse lente n’écrase pas celle de la dernière demande', async () => {
    const lente = attendue();
    await choisir('ville', 'Abidjan');
    const derniere = attendue();

    const abidjan = reponse();
    abidjan.totaux = { ...abidjan.totaux, installations: 900 };
    await repondre(derniere, abidjan);
    await repondre(lente);

    expect(texte()).toContain('900 installations');
    expect(texte()).not.toContain('1 234');
  });

  it('filtre par ville avec l’id public', async () => {
    await repondre(attendue());
    await choisir('ville', 'Abidjan');

    const req = attendue();
    expect(req.request.params.get('ville')).toBe('vi_abj');
    await repondre(req);
  });

  it('dates choisies : repart de la période affichée et refuse un « Du » après le « Au »', async () => {
    await repondre(attendue());
    await choisir('periode', 'dates');
    http.expectNone(chemin);
    expect((racine().querySelector('#du') as HTMLInputElement).value).toBe('2026-12-10');

    await choisir('au', '2026-12-01');

    http.expectNone(chemin);
    expect(texte(racine().querySelector('[role="alert"]'))).toBe(
      'La date « Du » doit précéder la date « Au ».',
    );
    expect(racine().querySelector('#du')?.getAttribute('aria-invalid')).toBe('true');

    await choisir('au', '2026-12-31');
    const req = attendue();
    expect(req.request.params.get('du')).toBe('2026-12-10');
    expect(req.request.params.get('au')).toBe('2026-12-31');
    await repondre(req);
    expect(racine().querySelector('[role="alert"]')).toBeNull();
  });

  it('affiche le message de l’API et propose de réessayer', async () => {
    attendue().flush(
      {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Données invalides.',
          details: { au: ['La période ne peut pas dépasser 400 jours.'] },
        },
      },
      { status: 422, statusText: 'Unprocessable Content' },
    );
    await stable();

    expect(texte(racine().querySelector('.erreur'))).toContain(
      'La période ne peut pas dépasser 400 jours.',
    );
    const reessayer = [...racine().querySelectorAll('button')].find(
      (b) => texte(b) === 'Réessayer',
    )!;
    reessayer.click();
    await repondre(attendue());
    expect(racine().querySelector('.erreur')).toBeNull();
  });

  it('sans aucune installation : un message à la place de la courbe et du tableau', async () => {
    await repondre(
      attendue(),
      reponse({
        totaux: {
          installations: 0,
          actifs_jour: 0,
          actifs_7_jours: 0,
          actifs_30_jours: 0,
          par_plateforme: { android: 0, ios: 0, inconnue: 0 },
        },
        series: [],
      }),
    );

    expect(texte()).toContain('Aucun téléphone n’a encore installé l’app.');
    expect(racine().querySelector('table')).toBeNull();
    expect(racine().querySelector('app-courbe-actifs')).toBeNull();
  });
});
