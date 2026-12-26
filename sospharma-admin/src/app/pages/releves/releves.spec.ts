import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TerritoireService } from '../../noyau/territoire.service';
import { TableauBord } from '../tableau-bord/tableau-bord';
import { Releves } from './releves';

describe('Relevés à valider', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: TerritoireService,
          useValue: { villes: signal([]), charger: () => Promise.resolve() },
        },
      ],
    });
  });

  it('ouvre la file depuis la carte du tableau de bord', async () => {
    const fixture = TestBed.createComponent(TableauBord);
    await fixture.whenStable();
    const carte = [...(fixture.nativeElement as HTMLElement).querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Relevés à valider'),
    );
    expect(carte?.getAttribute('href')).toBe('/releves?statut=envoye');
  });

  it('liste les relevés du statut demandé, chacun vers sa page', async () => {
    const fixture = TestBed.createComponent(Releves);
    fixture.componentRef.setInput('statut', 'envoye');
    fixture.detectChanges();
    const requete = TestBed.inject(HttpTestingController).expectOne((r) =>
      r.url.endsWith('/admin/releves'),
    );
    expect(requete.request.params.get('filter[statut]')).toBe('envoye');
    requete.flush({
      success: true,
      data: [
        {
          id: 're_1',
          type: 'creation',
          statut: 'envoye',
          origine: 'public',
          champs: { nom: 'Pharmacie du Marché' },
          ville: { id: 'vi_abj', nom: 'Abidjan' },
          agent: null,
          recu_le: '2026-12-20T09:05:00Z',
        },
      ],
      meta: { pagination: { page: 1, per_page: 20, total: 1, last_page: 1 } },
    });
    await new Promise((fin) => setTimeout(fin));
    await fixture.whenStable();
    const racine = fixture.nativeElement as HTMLElement;
    expect(racine.querySelector('tbody a')?.getAttribute('href')).toBe('/releves/re_1');
    expect(racine.querySelector('tbody')?.textContent).toContain('Usager');
  });
});
