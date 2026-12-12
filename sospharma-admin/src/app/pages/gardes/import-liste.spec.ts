import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionService } from '../../noyau/session.service';
import { TerritoireService } from '../../noyau/territoire.service';
import { ImportListe } from './import-liste';

describe('ImportListe, choix de la source', () => {
  async function afficher(admin: boolean): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [ImportListe],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionService, useValue: { estAdmin: () => admin } },
        {
          provide: TerritoireService,
          useValue: { villes: signal([]), charger: () => Promise.resolve() },
        },
      ],
    });
    const fixture = TestBed.createComponent(ImportListe);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('ouvre le fichier tableur en premier pour un admin, le texte restant à côté', async () => {
    const racine = await afficher(true);

    const choix = [...racine.querySelectorAll('fieldset label')].map((l) => l.textContent?.trim());
    expect(choix).toEqual(['Fichier tableur', 'Texte du PDF']);
    expect(racine.querySelector('app-import-liste-tableur')).not.toBeNull();
    expect(racine.querySelector('textarea')).toBeNull();
  });

  it('cache le fichier tableur à un éditeur de ville', async () => {
    const racine = await afficher(false);

    expect(racine.textContent).not.toContain('Fichier tableur');
    expect(racine.querySelector('app-import-liste-tableur')).toBeNull();
    expect(racine.querySelector('textarea')).not.toBeNull();
  });
});
