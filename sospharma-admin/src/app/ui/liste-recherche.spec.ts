import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ListeRecherche, OptionListe } from './liste-recherche';

@Component({
  imports: [FormsModule, ListeRecherche],
  template: `
    <form (ngSubmit)="envois = envois + 1">
      <app-liste-recherche
        name="ville"
        idChamp="ville"
        choixVide="Toutes les villes"
        [options]="villes()"
        [(ngModel)]="ville"
        (ngModelChange)="changements.push($event)"
      />
    </form>
    <app-liste-recherche
      idChamp="pharmacie"
      [chercher]="chercher"
      (choisie)="choisies.push($event.nom)"
    />
  `,
})
class Hote {
  villes = signal<OptionListe[]>([
    { id: 'kan', nom: 'Kaniasso' },
    { id: 'mnk', nom: 'Mankono' },
    { id: 'man', nom: 'Man' },
    { id: 'sp', nom: 'San-Pédro' },
  ]);
  ville = 'sp';
  envois = 0;
  changements: string[] = [];
  choisies: string[] = [];
  chercher = vi.fn((q: string): Promise<OptionListe[]> =>
    Promise.resolve([{ id: q, nom: `Pharmacie ${q}`, detail: 'Cocody' }]),
  );
}

describe('ListeRecherche', () => {
  let fixture: ComponentFixture<Hote>;
  const racine = () => fixture.nativeElement as HTMLElement;
  const texte = () => racine().textContent!.replace(/\s+/g, ' ');
  const champ = (id = 'ville') => racine().querySelector<HTMLInputElement>(`#${id}`)!;
  const options = () => [...racine().querySelectorAll<HTMLElement>('[role=option]')];
  const noms = () => options().map((o) => o.textContent!.replace(/\s+/g, ' ').trim());

  async function stable(ms = 0): Promise<void> {
    await new Promise((fin) => setTimeout(fin, ms));
    await fixture.whenStable();
  }
  async function taper(valeur: string, id = 'ville'): Promise<void> {
    champ(id).value = valeur;
    champ(id).dispatchEvent(new Event('input'));
    await stable();
  }
  async function quitter(): Promise<void> {
    champ().dispatchEvent(new Event('blur'));
    await stable();
  }
  async function touche(key: string): Promise<KeyboardEvent> {
    const e = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true });
    champ().dispatchEvent(e);
    await stable();
    return e;
  }

  beforeEach(async () => {
    fixture = TestBed.createComponent(Hote);
    fixture.detectChanges();
    await stable();
  });

  it('montre le nom du choix, même quand la liste arrive après la valeur', async () => {
    expect(champ().value).toBe('San-Pédro');
    fixture.componentInstance.villes.set([]);
    await stable();
    expect(champ().value).toBe('');
    fixture.componentInstance.villes.set([{ id: 'sp', nom: 'San-Pédro' }]);
    await stable();
    expect(champ().value).toBe('San-Pédro');
  });

  it('cherche sans accents ni tirets, le nom exact en premier', async () => {
    champ().click();
    await stable();
    expect(noms()).toHaveLength(5);
    await taper('san pe');
    expect(noms()).toEqual(['San-Pédro']);
    await taper('man');
    expect(noms()).toEqual(['Man', 'Mankono']);
    await taper('zzz');
    expect(texte()).toContain('Aucun résultat pour « zzz ».');
  });

  it('se conduit au clavier : flèche, Entrée sans envoyer le formulaire, Échap', async () => {
    await taper('man');
    await touche('ArrowDown');
    expect(champ().getAttribute('aria-activedescendant')).toBe(options()[1].id);
    expect((await touche('Enter')).defaultPrevented).toBe(true);
    expect(fixture.componentInstance.ville).toBe('mnk');
    expect(champ().value).toBe('Mankono');
    expect(champ().getAttribute('aria-expanded')).toBe('false');

    await taper('kan');
    await touche('Escape');
    expect(champ().value).toBe('Mankono');
    expect(fixture.componentInstance.changements).toEqual(['mnk']);
    expect(fixture.componentInstance.envois).toBe(0);
  });

  it('en quittant : nom entier choisi, texte incomplet oublié, champ vidé = toutes', async () => {
    await taper('MAN');
    await quitter();
    expect(fixture.componentInstance.ville).toBe('man');
    await taper('ma');
    await quitter();
    expect(champ().value).toBe('Man');
    await taper('');
    await quitter();
    expect(champ().value).toBe('Toutes les villes');
    expect(fixture.componentInstance.changements).toEqual(['man', '']);
  });

  it('interroge l’API une fois la frappe finie, puis se vide après le choix', async () => {
    const { chercher, choisies } = fixture.componentInstance;
    await taper('l', 'pharmacie');
    expect(texte()).toContain('Tapez au moins 2 lettres.');
    await taper('la', 'pharmacie');
    await taper('lat', 'pharmacie');
    await stable(350);
    expect(chercher.mock.calls).toEqual([['lat']]);
    expect(noms()).toEqual(['Pharmacie lat · Cocody']);
    options()[0].click();
    await stable();
    expect(choisies).toEqual(['Pharmacie lat']);
    expect(champ('pharmacie').value).toBe('');
    expect(options()).toHaveLength(0);
  });

  it('dit quand la recherche échoue', async () => {
    fixture.componentInstance.chercher.mockRejectedValueOnce(new Error('réseau'));
    await taper('lat', 'pharmacie');
    await stable(350);
    expect(texte()).toContain('La recherche a échoué.');
  });
});
