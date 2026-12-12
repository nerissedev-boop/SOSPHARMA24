import { act, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { rendre } from '../../lib/tests/rendu';
import { BarreOnglets } from '../BarreOnglets';
import { PiedFixe } from '../Mise';
import { useReservesBas } from '../reserveBas';

let mockAuPremierPlan = true;
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: jest.fn() }),
  useIsFocused: () => mockAuPremierPlan,
}));

const nombre = () => Object.keys(useReservesBas.getState().elements).length;

beforeEach(() => {
  mockAuPremierPlan = true;
  useReservesBas.setState({ elements: {} });
});

describe('Éléments posés en bas de l’écran', () => {
  it('la barre d’onglets et un pied fixe s’inscrivent, et se retirent au démontage', async () => {
    const { unmount } = await rendre(
      <>
        <PiedFixe>
          <Text>Envoyer</Text>
        </PiedFixe>
        <BarreOnglets actif="accueil" onSelection={() => undefined} />
      </>,
    );
    expect(screen.getByText('Envoyer')).toBeTruthy();
    expect(nombre()).toBe(2);
    await act(async () => unmount());
    expect(nombre()).toBe(0);
  });

  it('un écran recouvert (onglets sous la fiche) ne compte pas', async () => {
    mockAuPremierPlan = false;
    await rendre(<BarreOnglets actif="accueil" onSelection={() => undefined} />);
    expect(nombre()).toBe(0);
  });
});
