import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { rendre } from '../../lib/tests/rendu';
import { jetonsJour } from '../../theme/jetons';
import { BarreOnglets } from '../BarreOnglets';
import { HiAmbulance24px, HiGeoLocation, HiGeoLocationOutline, HiHome, HiHomeOutline } from '../icones/healthicons';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: jest.fn() }), useIsFocused: () => true }));

/** Rendu JSON d'un élément, pour comparer une icône à celle qu'on attend. */
async function rendu(element: React.ReactElement): Promise<string> {
  await rendre(element);
  return JSON.stringify(screen.toJSON());
}

/** Début du premier tracé : il suffit à reconnaître l'icône. */
function extrait(json: string): string {
  const debut = json.indexOf('"d"');
  // Sans tracé, toContain('') passerait toujours : le test échoue plutôt que de mentir.
  if (debut < 0) throw new Error('Aucun tracé dans ce rendu');
  return json.slice(debut, debut + 80);
}

describe('Barre d’onglets', () => {
  it('Urgence : l’ambulance blanche dans le rond rouge, pas un « + » qui se lirait « ajouter »', async () => {
    const ambulance = await rendu(<HiAmbulance24px size={26} color={jetonsJour.blanc} />);
    await rendre(<BarreOnglets actif="accueil" onSelection={jest.fn()} />);
    expect(JSON.stringify(screen.toJSON())).toContain(extrait(ambulance));
  });

  it('Urgence : l’ambulance garde sa grille de 24, sinon elle sort à moitié taille en haut à gauche du rond', async () => {
    const ambulance = await rendu(<HiAmbulance24px size={26} color={jetonsJour.blanc} />);
    expect(ambulance).toContain('"vbWidth":24');
    expect(ambulance).toContain('"vbHeight":24');
  });

  it('Urgence : ambulance de 26 comme les autres icônes, rond de 40 remonté de 8, libellé sur la ligne des autres', async () => {
    await rendre(<BarreOnglets actif="accueil" onSelection={jest.fn()} />);
    const rond = StyleSheet.flatten(screen.getByTestId('onglet-urgence-rond').props.style);
    expect(rond).toMatchObject({ width: 40, height: 40, borderRadius: 20, marginTop: -8, backgroundColor: jetonsJour.rougeVif });
    const icone = screen.getByTestId('onglet-urgence-rond').children[0] as { props: { width?: number } };
    expect(icone.props.width).toBe(26);
    // Haut du libellé : marge + icône + écart, identique pour Accueil (4 + 26 + 4) et Urgence (-8 + 40 + 2).
    const hautLibelle = (testID: string, icone: number, marge = 0) => {
      const onglet = StyleSheet.flatten(screen.getByTestId(testID).props.style);
      return onglet.paddingTop + marge + icone + onglet.gap;
    };
    expect(hautLibelle('onglet-urgence', 40, -8)).toBe(hautLibelle('onglet-accueil', 26));
  });

  it.each([
    ['accueil', HiHome, HiHomeOutline],
    ['carte', HiGeoLocation, HiGeoLocationOutline],
  ] as const)('%s : plein quand l’onglet est actif, en contour au repos', async (cle, Plein, Contour) => {
    const plein = await rendu(<Plein size={26} color={jetonsJour.ongletActif} />);
    const contour = await rendu(<Contour size={26} color={jetonsJour.ongletInactif} />);

    await rendre(<BarreOnglets actif={cle} onSelection={jest.fn()} />);
    expect(JSON.stringify(screen.toJSON())).toContain(extrait(plein));

    await rendre(<BarreOnglets actif={cle === 'accueil' ? 'carte' : 'accueil'} onSelection={jest.fn()} />);
    expect(JSON.stringify(screen.toJSON())).toContain(extrait(contour));
  });

  it('un appui sur un onglet le transmet', async () => {
    const onSelection = jest.fn();
    await rendre(<BarreOnglets actif="accueil" onSelection={onSelection} />);
    await fireEvent.press(screen.getByTestId('onglet-urgence'));
    expect(onSelection).toHaveBeenCalledWith('urgence');
  });
});
