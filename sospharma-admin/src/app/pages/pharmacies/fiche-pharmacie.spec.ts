import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { SessionService } from '../../noyau/session.service';
import { Pharmacie } from '../../noyau/types';
import { FichePharmacie } from './fiche-pharmacie';

const chemin = `${environment.apiUrl}/admin/pharmacies/ph_etoile`;

function pharmacie(positionConfirmeeLe: string | null): Pharmacie {
  return {
    id: 'ph_etoile',
    nom: 'Pharmacie de l’Étoile',
    pharmacien: null,
    adresse: 'Face au marché de Cocody',
    quartier: null,
    ville: null,
    zone: null,
    telephone: null,
    whatsapp: null,
    position: { lat: 5.36, lng: -3.96 },
    position_confirmee_le: positionConfirmeeLe,
    h24: false,
    services: [],
    photo_facade: null,
    assurances: [],
    horaires: [],
    verifiee_le: null,
    actif: true,
    cree_le: null,
    modifie_le: null,
  };
}

describe('FichePharmacie, position vérifiée sur place', () => {
  let fixture: ComponentFixture<FichePharmacie>;
  let http: HttpTestingController;

  async function stable(): Promise<void> {
    await new Promise((fin) => setTimeout(fin));
    await fixture.whenStable();
  }

  const racine = () => fixture.nativeElement as HTMLElement;
  const champ = (id: string) => racine().querySelector(`#${id}`) as HTMLInputElement;
  const caseConfirmee = () =>
    racine().querySelector('input[name="positionConfirmee"]') as HTMLInputElement;

  async function ouvrir(p: Pharmacie): Promise<void> {
    fixture = TestBed.createComponent(FichePharmacie);
    fixture.componentRef.setInput('id', 'ph_etoile');
    fixture.detectChanges();
    http.expectOne(chemin).flush({ success: true, data: p });
    await stable();
    http.match(`${chemin}/telephones`).forEach((r) => r.flush({ success: true, data: [] }));
    await stable();
  }

  async function saisir(id: string, valeur: string): Promise<void> {
    champ(id).value = valeur;
    champ(id).dispatchEvent(new Event('input'));
    await stable();
  }

  async function enregistrer(): Promise<Record<string, unknown>> {
    const bouton = [...racine().querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Enregistrer',
    )!;
    bouton.click();
    await stable();
    const req = http.expectOne((r) => r.url === chemin && r.method === 'PATCH');
    const corps = req.request.body as Record<string, unknown>;
    req.flush({ success: true, data: { ...pharmacie(null), ...corps } });
    await stable();
    return corps;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [FichePharmacie],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionService, useValue: { estAdmin: () => true } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('position confirmée : affiche la date et ne renvoie rien si seule la fiche change', async () => {
    await ouvrir(pharmacie('2026-12-03T09:15:00Z'));

    expect(racine().textContent).toContain('Position vérifiée sur place le 3 Dec 2026.');
    expect(caseConfirmee().checked).toBe(true);

    await saisir('nom', 'Pharmacie Étoile');
    expect('position_confirmee' in (await enregistrer())).toBe(false);
  });

  it('des coordonnées modifiées décochent la case et repartent approximatives', async () => {
    await ouvrir(pharmacie('2026-12-03T09:15:00Z'));

    await saisir('lat', '5.3612');

    expect(caseConfirmee().checked).toBe(false);
    const corps = await enregistrer();
    expect(corps['latitude']).toBe(5.3612);
    expect(corps['position_confirmee']).toBe(false);
  });

  it('coordonnées modifiées puis rétablies : rien n’est envoyé', async () => {
    await ouvrir(pharmacie('2026-12-03T09:15:00Z'));

    await saisir('lat', '5.3612');
    await saisir('lat', '5.36');

    expect(caseConfirmee().checked).toBe(true);
    expect('position_confirmee' in (await enregistrer())).toBe(false);
  });

  it('position approximative : la case cochée atteste la position', async () => {
    await ouvrir(pharmacie(null));

    expect(racine().textContent).toContain('Position approximative');
    caseConfirmee().click();
    await stable();

    expect((await enregistrer())['position_confirmee']).toBe(true);
  });

  it('sans coordonnées, la case ne peut pas être cochée', async () => {
    await ouvrir({ ...pharmacie(null), position: null });

    expect(caseConfirmee().disabled).toBe(true);
  });
});
