import { fireEvent, renderHook, screen, waitFor } from '@testing-library/react-native';

import type { Ville } from '@/commun/api';
import { usePreferences, useSession, type ZoneChoisie } from '@/commun/lib';
import { creerClientTest, rendre } from '@/commun/lib/tests/rendu';

import { clesTerritoire } from '../api';
import ChangerZone from '../ecrans/ChangerZone';
import Communes from '../ecrans/Communes';
import { useZoneCourante } from '../hooks/useZone';

const mockRouteur = {
  push: jest.fn(),
  navigate: jest.fn(),
  back: jest.fn(),
  replace: jest.fn(),
  dismissTo: jest.fn(),
  canGoBack: () => true,
  canDismiss: () => true,
};
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => mockRouteur,
  useLocalSearchParams: () => mockParams,
}));

const COCODY: ZoneChoisie = { zoneId: 'abj-cocody', nom: 'Cocody', villeId: 'abj', villeNom: 'Abidjan', latitude: 5.36, longitude: -3.98, source: 'manuelle' };
const YAMOUSSOUKRO: ZoneChoisie = {
  zoneId: 'yam-yamoussoukro',
  nom: 'Yamoussoukro',
  villeId: 'yam',
  villeNom: 'Yamoussoukro',
  latitude: 6.82,
  longitude: -5.28,
  source: 'manuelle',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  useSession.setState({ position: { latitude: 5.36, longitude: -3.98 } });
  usePreferences.setState({ paysCode: 'CI', zone: COCODY });
});

describe('Changer de zone : les autres villes ouvertes', () => {
  it('à Abidjan, Yamoussoukro (ouverte) passe avant Bouaké (bientôt)', async () => {
    await rendre(<ChangerZone />);
    expect(await screen.findByTestId('ville-yam')).toBeTruthy();
    const villes = screen.getAllByRole('button', { name: /^(Yamoussoukro|Bouaké, Bientôt)$/ });
    expect(villes.map((v) => v.props.accessibilityLabel)).toEqual(['Yamoussoukro', 'Bouaké, Bientôt']);
  });

  it('une ville à une seule commune : choisie d’un appui, retour à l’accueil', async () => {
    await rendre(<ChangerZone />);
    await fireEvent.press(await screen.findByTestId('ville-yam'));
    await waitFor(() => expect(mockRouteur.dismissTo).toHaveBeenCalledWith('/'));
    expect(usePreferences.getState().zone).toEqual(YAMOUSSOUKRO);
    expect(mockRouteur.push).not.toHaveBeenCalled();
  });

  it('une ville à plusieurs communes : leur liste, sans changer de zone', async () => {
    usePreferences.setState({ zone: YAMOUSSOUKRO });
    await rendre(<ChangerZone />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Abidjan, 13 communes' }));
    expect(mockRouteur.push).toHaveBeenCalledWith({ pathname: '/zone/communes', params: { ville: 'abj' } });
    expect(usePreferences.getState().zone).toEqual(YAMOUSSOUKRO);
  });

  it('nombre de communes inconnu (ancienne API) : les communes sont lues avant de trancher', async () => {
    const client = creerClientTest();
    client.setQueryData<Ville[]>(clesTerritoire.villes('CI'), [
      { id: 'yam', pays_code: 'CI', nom: 'Yamoussoukro', statut: 'ouverte', latitude: 6.82, longitude: -5.28, nombre_communes: 0 },
      { id: 'abj', pays_code: 'CI', nom: 'Abidjan', statut: 'ouverte', latitude: 5.33, longitude: -4.02, nombre_communes: 0 },
    ]);
    usePreferences.setState({ zone: YAMOUSSOUKRO });
    await rendre(<ChangerZone />, { client });
    await fireEvent.press(await screen.findByTestId('ville-abj'));
    await waitFor(() => expect(mockRouteur.push).toHaveBeenCalledWith({ pathname: '/zone/communes', params: { ville: 'abj' } }));
    expect(usePreferences.getState().zone).toEqual(YAMOUSSOUKRO);
  });

  it('dans une ville à une seule commune, pas de lien « Toutes les communes (1) »', async () => {
    usePreferences.setState({ zone: YAMOUSSOUKRO });
    await rendre(<ChangerZone />);
    expect(await screen.findByTestId('commune-yam-yamoussoukro')).toBeTruthy();
    expect(screen.queryByTestId('lien-toutes-communes')).toBeNull();
  });

  it('la recherche trouve les villes, accents ou non', async () => {
    await rendre(<ChangerZone />);
    await screen.findByTestId('ville-yam');
    await fireEvent.changeText(screen.getByTestId('champ-recherche-zone'), 'bouake');
    expect(await screen.findByRole('button', { name: 'Bouaké, Bientôt' })).toBeTruthy();
    expect(screen.queryByTestId('ville-yam')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('champ-recherche-zone'), 'yamou');
    expect(await screen.findByTestId('ville-yam')).toBeTruthy();
  });
});

describe('Communes d’une autre ville (?ville=…)', () => {
  it('liste les communes de la ville demandée et choisit la commune dans cette ville', async () => {
    mockParams = { ville: 'abj' };
    usePreferences.setState({ zone: YAMOUSSOUKRO });
    await rendre(<Communes />);
    await fireEvent.press(await screen.findByTestId('commune-abj-abobo'));
    expect(usePreferences.getState().zone).toEqual(expect.objectContaining({ zoneId: 'abj-abobo', villeId: 'abj', villeNom: 'Abidjan' }));
    expect(mockRouteur.dismissTo).toHaveBeenCalledWith('/');
  });
});

describe('Nom de la zone', () => {
  it('« Cocody, Abidjan », mais « Yamoussoukro » une seule fois', async () => {
    expect((await renderHook(() => useZoneCourante())).result.current.libelle).toBe('Cocody, Abidjan');
    usePreferences.setState({ zone: YAMOUSSOUKRO });
    expect((await renderHook(() => useZoneCourante())).result.current.libelle).toBe('Yamoussoukro');
  });
});
