import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import localeFr from '@angular/common/locales/fr';
import { LOCALE_ID } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { IndicateursVille, VilleAdmin } from '../../noyau/types';
import { Villes } from './villes';

registerLocaleData(localeFr);

const base = environment.apiUrl;

function ville(
  id: string,
  nom: string,
  statut: VilleAdmin['statut'],
  indicateurs: Partial<IndicateursVille> = {},
): VilleAdmin {
  return {
    id,
    nom,
    statut,
    pays: 'CI',
    centre: { lat: 7.69, lng: -5.03 },
    actif: true,
    indicateurs: {
      communes: 1,
      pharmacies: 0,
      pharmacies_sans_position: 0,
      tour_en_cours: null,
      prochain_tour: null,
      tours_non_publies: 0,
      utilisateurs: { installations: 0, actifs_7_jours: 0, actifs_30_jours: 0 },
      ...indicateurs,
    },
  };
}

const abidjan = ville('vi_abj', 'Abidjan', 'ouverte', {
  communes: 13,
  pharmacies: 1240,
  pharmacies_sans_position: 31,
  tour_en_cours: {
    id: 'tg_abj',
    debut: '2026-12-12T08:00:00Z',
    fin: '2026-12-19T08:00:00Z',
    pharmacies: 96,
  },
  utilisateurs: { installations: 1500, actifs_7_jours: 420, actifs_30_jours: 900 },
});
const bouake = ville('vi_bke', 'Bouaké', 'bientot', {
  pharmacies: 8,
  pharmacies_sans_position: 2,
  prochain_tour: { id: 'tg_bke', debut: '2026-12-20T08:00:00Z', fin: '2026-12-27T08:00:00Z' },
  tours_non_publies: 1,
  utilisateurs: { installations: 12, actifs_7_jours: 3, actifs_30_jours: 7 },
});
const korhogo = ville('vi_kor', 'Korhogo', 'bientot');

describe('Villes', () => {
  let fixture: ComponentFixture<Villes>;
  let http: HttpTestingController;
  const showModal = HTMLDialogElement.prototype.showModal;
  const close = HTMLDialogElement.prototype.close;

  async function stable(): Promise<void> {
    await new Promise((fin) => setTimeout(fin));
    await fixture.whenStable();
  }

  const racine = () => fixture.nativeElement as HTMLElement;
  const texte = (el: Element | null = racine()) =>
    (el?.textContent ?? '').replace(/[\s  ]+/g, ' ').trim();
  const ligne = (nom: string) =>
    [...racine().querySelectorAll('tbody tr')].find((tr) => texte(tr).startsWith(nom))!;
  const bouton = (dans: Element, libelle: string) =>
    [...dans.querySelectorAll('button')].find((b) => texte(b) === libelle) as HTMLButtonElement;
  const dialogue = () => racine().querySelector('dialog')!;

  async function repondreListe(villes = [abidjan, bouake, korhogo]): Promise<void> {
    const req = http.expectOne((r) => r.url === `${base}/admin/villes`);
    expect(req.request.params.get('filter[pays]')).toBe('CI');
    expect(req.request.params.get('per_page')).toBe('100');
    expect(req.request.params.get('sort')).toBe('nom');
    req.flush({ success: true, data: villes });
    await stable();
  }

  beforeAll(() => {
    // jsdom n'ouvre pas encore les <dialog> en modale.
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });

  afterAll(() => {
    HTMLDialogElement.prototype.showModal = showModal;
    HTMLDialogElement.prototype.close = close;
  });

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [Villes],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOCALE_ID, useValue: 'fr' },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Villes);
    fixture.detectChanges();
    await stable();
  });

  afterEach(() => http.verify());

  it('lit toutes les pages quand il y a plus de 100 villes', async () => {
    const premiere = http.expectOne((r) => r.url === `${base}/admin/villes`);
    expect(premiere.request.params.get('page')).toBe('1');
    premiere.flush({
      success: true,
      data: [abidjan, bouake],
      meta: { pagination: { page: 1, per_page: 100, total: 3, last_page: 2 } },
    });
    await stable();
    const seconde = http.expectOne((r) => r.url === `${base}/admin/villes`);
    expect(seconde.request.params.get('page')).toBe('2');
    seconde.flush({
      success: true,
      data: [korhogo],
      meta: { pagination: { page: 2, per_page: 100, total: 3, last_page: 2 } },
    });
    await stable();

    expect(racine().querySelectorAll('tbody tr').length).toBe(3);
  });

  it('colonnes : statut, pharmacies, garde, utilisateurs à droite, et une ligne de total', async () => {
    await repondreListe();

    expect([...racine().querySelectorAll('thead th')].map((th) => texte(th))).toEqual([
      'Ville',
      'Statut',
      'Pharmacies',
      'Garde en cours',
      'Installations',
      'Actifs 7 j',
      'Actifs 30 j',
      'Action',
    ]);
    expect(
      [...racine().querySelectorAll('thead th')].every((th) => th.getAttribute('scope') === 'col'),
    ).toBe(true);

    const a = [...ligne('Abidjan').querySelectorAll('td')].map((td) => texte(td));
    expect(a).toEqual([
      'Abidjan 13 communes Modifier',
      'Ouverte',
      '1 240 dont 31 avec position à confirmer',
      '12 → 19 déc. · 96 pharmacies',
      '1 500',
      '420',
      '900',
      'Repasser en bientôt',
    ]);
    expect(ligne('Abidjan').querySelector('a')?.getAttribute('href')).toBe('/gardes/tg_abj');
    expect(ligne('Abidjan').querySelector('.pastille-verte')).not.toBeNull();

    const garde = ligne('Bouaké').querySelectorAll('td')[3];
    expect([...garde.children].map((el) => texte(el))).toEqual([
      'Aucune',
      'prochain le 20 déc.',
      '1 tour à publier',
    ]);
    expect(garde.querySelector('.text-ocre')?.textContent).toContain('1 tour à publier');
    expect(garde.querySelector('a[href*="brouillon"]')?.getAttribute('href')).toBe(
      '/gardes?statut=brouillon&ville=vi_bke',
    );
    expect(ligne('Bouaké').querySelector('.pastille-grise')).not.toBeNull();

    const chiffres = [...ligne('Bouaké').querySelectorAll('td')].slice(4, 7);
    expect(chiffres.every((td) => td.classList.contains('text-right'))).toBe(true);
    expect(chiffres.every((td) => td.classList.contains('tabular-nums'))).toBe(true);

    const total = [...racine().querySelectorAll('tfoot td')].map((td) => texte(td));
    expect(total).toEqual([
      'Total · 3 villes',
      '1 248 dont 33 avec position à confirmer',
      '',
      '1 512',
      '423',
      '907',
      '',
    ]);
  });

  it('ouvre une ville après confirmation et met la ligne à jour', async () => {
    await repondreListe();

    bouton(ligne('Bouaké'), 'Ouvrir la ville').click();
    await stable();

    expect(dialogue().open).toBe(true);
    expect(texte(dialogue().querySelector('h2'))).toBe('Ouvrir Bouaké ?');
    expect(texte(dialogue())).toContain('Ses 8 pharmacies apparaîtront dans l’app.');
    expect(texte(dialogue().querySelector('.text-ocre'))).toBe(
      'Aucun tour de garde en cours : l’app n’affichera pas de pharmacie de garde.',
    );
    http.expectNone(`${base}/admin/villes/vi_bke`);

    bouton(dialogue(), 'Ouvrir la ville').click();
    const req = http.expectOne(`${base}/admin/villes/vi_bke`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ statut: 'ouverte' });
    req.flush({ success: true, data: { ...bouake, statut: 'ouverte' } });
    await stable();

    expect(dialogue().open).toBe(false);
    expect(texte(ligne('Bouaké').querySelectorAll('td')[1])).toBe('Ouverte');
    expect(bouton(ligne('Bouaké'), 'Repasser en bientôt')).toBeTruthy();
    expect(texte(racine().querySelector('.succes'))).toBe('Bouaké est ouverte dans l’app.');
  });

  const formulaire = () => racine().querySelector('app-formulaire-ville dialog')!;
  async function saisir(id: string, valeur: string): Promise<void> {
    const champ = racine().querySelector<HTMLInputElement>(`#${id}`)!;
    champ.value = valeur;
    champ.dispatchEvent(new Event('input'));
    await stable();
  }

  it('ajoute une ville connue : le centre se remplit, puis la liste est relue', async () => {
    await repondreListe();
    bouton(racine(), 'Ajouter une ville').click();
    http
      .expectOne((r) => r.url === `${base}/admin/villes/catalogue`)
      .flush({ success: true, data: [{ nom: 'Séguéla', centre: { lat: 7.9614, lng: -6.6702 } }] });
    await stable();

    await saisir('ville-nom', 'seguela');
    expect(racine().querySelector<HTMLInputElement>('#ville-latitude')!.value).toBe('7.9614');
    expect(texte(formulaire())).toContain('Centre rempli d’après OpenStreetMap.');
    await saisir('ville-nom', 'Séguéla');

    bouton(formulaire(), 'Créer la ville').click();
    const req = http.expectOne(`${base}/admin/villes`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      pays: 'CI',
      statut: 'bientot',
      nom: 'Séguéla',
      latitude: 7.9614,
      longitude: -6.6702,
    });
    req.flush({ success: true, data: { id: 'vi_seg', nom: 'Séguéla', statut: 'bientot' } });
    await stable();
    await repondreListe([abidjan, ville('vi_seg', 'Séguéla', 'bientot')]);

    expect(texte(racine().querySelector('.succes'))).toContain('Séguéla est ajoutée');
    expect(ligne('Séguéla')).toBeTruthy();
  });

  it('modifie une ville : position collée d’un bloc, refus de l’API sous son champ', async () => {
    await repondreListe();
    bouton(ligne('Bouaké'), 'Modifier').click();
    await stable();
    expect(texte(formulaire().querySelector('h2'))).toBe('Modifier Bouaké');
    await saisir('ville-latitude', '7.7000, -5.0400');
    await saisir('ville-nom', 'Korhogo');

    bouton(formulaire(), 'Enregistrer les changements').click();
    const refus = http.expectOne(`${base}/admin/villes/vi_bke`);
    expect(refus.request.method).toBe('PATCH');
    expect(refus.request.body).toEqual({ nom: 'Korhogo', latitude: 7.7, longitude: -5.04 });
    refus.flush(
      {
        success: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Korhogo existe déjà.',
          details: { nom: ['Korhogo existe déjà.'] },
        },
      },
      { status: 422, statusText: 'Unprocessable Content' },
    );
    await stable();
    expect(texte(racine().querySelector('#erreur-ville-nom'))).toBe('Korhogo existe déjà.');

    await saisir('ville-nom', 'Bouaké-Ville');
    bouton(formulaire(), 'Enregistrer les changements').click();
    http
      .expectOne(`${base}/admin/villes/vi_bke`)
      .flush({ success: true, data: { id: 'vi_bke', nom: 'Bouaké-Ville' } });
    await stable();
    expect(texte(ligne('Bouaké-Ville').querySelectorAll('td')[2])).toContain('8');
  });

  it('annuler ferme la confirmation sans rien envoyer', async () => {
    await repondreListe();

    bouton(ligne('Abidjan'), 'Repasser en bientôt').click();
    await stable();
    expect(texte(dialogue().querySelector('h2'))).toBe('Repasser Abidjan en « bientôt » ?');
    expect(texte(dialogue())).toContain('Ses 1 240 pharmacies disparaîtront de l’app.');
    expect(dialogue().querySelector('.text-ocre')).toBeNull();

    bouton(dialogue(), 'Annuler').click();
    await stable();

    expect(dialogue().open).toBe(false);
    http.expectNone(`${base}/admin/villes/vi_abj`);
  });

  it('affiche le refus de l’API dans la confirmation, qui reste ouverte', async () => {
    await repondreListe();

    bouton(ligne('Bouaké'), 'Ouvrir la ville').click();
    await stable();
    bouton(dialogue(), 'Ouvrir la ville').click();
    http.expectOne(`${base}/admin/villes/vi_bke`).flush(
      {
        success: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Impossible d’ouvrir Bouaké : aucune pharmacie active.',
          details: { statut: ['Impossible d’ouvrir Bouaké : aucune pharmacie active.'] },
        },
      },
      { status: 422, statusText: 'Unprocessable Content' },
    );
    await stable();

    expect(dialogue().open).toBe(true);
    expect(texte(dialogue().querySelector('[role="alert"]'))).toBe(
      'Impossible d’ouvrir Bouaké : aucune pharmacie active.',
    );
    expect(texte(ligne('Bouaké').querySelectorAll('td')[1])).toBe('Bientôt');
  });

  it('« Ouvrir la ville » est désactivé sans pharmacie, avec la raison', async () => {
    await repondreListe();

    const ouvrir = bouton(ligne('Korhogo'), 'Ouvrir la ville');
    expect(ouvrir.disabled).toBe(true);
    const raison = racine().querySelector(`#${ouvrir.getAttribute('aria-describedby')}`);
    expect(texte(raison)).toBe('Aucune pharmacie à montrer.');
    expect(bouton(ligne('Bouaké'), 'Ouvrir la ville').disabled).toBe(false);
  });

  it('filtre par statut et par nom, sans accents, et dit quand rien ne correspond', async () => {
    await repondreListe();
    const nomsAffiches = () =>
      [...racine().querySelectorAll('tbody tr')].map((tr) => texte(tr.querySelector('td')));

    const statut = racine().querySelector('#statut') as HTMLSelectElement;
    statut.value = 'bientot';
    statut.dispatchEvent(new Event('change'));
    await stable();
    expect(nomsAffiches()).toEqual(['Bouaké 1 commune Modifier', 'Korhogo 1 commune Modifier']);

    const recherche = racine().querySelector('#recherche') as HTMLInputElement;
    recherche.value = 'bouake';
    recherche.dispatchEvent(new Event('input'));
    await stable();
    expect(nomsAffiches()).toEqual(['Bouaké 1 commune Modifier']);
    expect(racine().querySelector('tfoot')).toBeNull();

    statut.value = 'ouverte';
    statut.dispatchEvent(new Event('change'));
    await stable();
    expect(texte(racine().querySelector('tbody'))).toBe(
      'Aucune ville ne correspond. Effacer les filtres',
    );

    bouton(racine().querySelector('tbody')!, 'Effacer les filtres').click();
    await stable();
    expect(nomsAffiches()).toHaveLength(3);
  });

  it('affiche l’erreur de chargement et propose de réessayer', async () => {
    http
      .expectOne((r) => r.url === `${base}/admin/villes`)
      .flush(
        {
          success: false,
          error: { code: 'SERVICE_INDISPONIBLE', message: 'Service indisponible.' },
        },
        { status: 503, statusText: 'Service Unavailable' },
      );
    await stable();

    expect(texte(racine().querySelector('.erreur'))).toContain('Service indisponible.');
    bouton(racine(), 'Réessayer').click();
    await stable();
    await repondreListe();
    expect(racine().querySelector('.erreur')).toBeNull();
    expect(racine().querySelectorAll('tbody tr')).toHaveLength(3);
  });
});
