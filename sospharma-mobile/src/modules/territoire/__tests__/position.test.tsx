import { act, fireEvent, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { AppState, Linking, type AppStateStatus } from 'react-native';

import { usePreferences, useSession, type ZoneChoisie } from '@/commun/lib';
import { rendre } from '@/commun/lib/tests/rendu';

import { OrigineDistances } from '../composants/OrigineDistances';
import { ABSENCE_AVANT_RELECTURE_MS, lirePositionFraiche, useSuiviPosition } from '../hooks/usePosition';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: jest.fn() }), useIsFocused: () => true }));
// Pas de position simulée de la démo : ces tests passent par le GPS (mocké).
jest.mock('@/commun/lib/config', () => ({ ...jest.requireActual('@/commun/lib/config'), positionSimulee: () => null }));

const gps = jest.mocked(Location);
const point = (latitude: number, longitude: number) => ({ coords: { latitude, longitude } }) as Location.LocationObject;
const autorisation = (status: string, canAskAgain = true) => ({ status, canAskAgain }) as unknown as Location.LocationPermissionResponse;

const COCODY: ZoneChoisie = { zoneId: 'abj-cocody', nom: 'Cocody', villeId: 'abj', villeNom: 'Abidjan', latitude: 5.36, longitude: -3.98, source: 'position' };
const ABOBO: ZoneChoisie = { ...COCODY, zoneId: 'abj-abobo', nom: 'Abobo', latitude: 5.42, longitude: -4.02, source: 'manuelle' };

/** Écouteurs AppState posés par les hooks, pour simuler une sortie puis un retour dans l'app. */
let ecouteurs: ((etat: AppStateStatus) => void)[] = [];
const changerEtat = async (etat: AppStateStatus) => {
  await act(async () => ecouteurs.forEach((f) => f(etat)));
};

beforeEach(() => {
  jest.clearAllMocks();
  ecouteurs = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, f) => {
    ecouteurs.push(f as (etat: AppStateStatus) => void);
    return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  gps.getForegroundPermissionsAsync.mockResolvedValue(autorisation('granted'));
  gps.requestForegroundPermissionsAsync.mockResolvedValue(autorisation('granted'));
  gps.getLastKnownPositionAsync.mockResolvedValue(null);
  gps.getCurrentPositionAsync.mockResolvedValue(point(5.35, -3.99));
  useSession.setState({ position: null });
  usePreferences.setState({ zone: COCODY });
});

afterEach(() => jest.restoreAllMocks());

describe('lirePositionFraiche', () => {
  it('demande une position en haute précision', async () => {
    expect(await lirePositionFraiche()).toEqual({ latitude: 5.35, longitude: -3.99 });
    expect(gps.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: Location.Accuracy.High });
  });

  it('GPS muet : la dernière position connue, sans attendre plus que le délai', async () => {
    gps.getCurrentPositionAsync.mockReturnValue(new Promise(() => undefined));
    gps.getLastKnownPositionAsync.mockResolvedValue(point(5.3, -4));
    expect(await lirePositionFraiche(20)).toEqual({ latitude: 5.3, longitude: -4 });
  });

  it('GPS coupé et aucune position connue : null', async () => {
    gps.getCurrentPositionAsync.mockRejectedValue(new Error('Location services are disabled'));
    expect(await lirePositionFraiche(20)).toBeNull();
  });
});

function Suivi() {
  useSuiviPosition();
  return null;
}

describe('useSuiviPosition', () => {
  it('à l’ouverture : la dernière position connue tout de suite, puis la position fraîche', async () => {
    gps.getLastKnownPositionAsync.mockResolvedValue(point(5.3, -4));
    const positions: unknown[] = [];
    const desabonner = useSession.subscribe((e) => positions.push(e.position));
    await rendre(<Suivi />);
    desabonner();
    expect(positions).toEqual([
      { latitude: 5.3, longitude: -4 },
      { latitude: 5.35, longitude: -3.99 },
    ]);
  });

  it('relit au retour dans l’app après 10 min, pas avant', async () => {
    const debut = Date.now();
    const horloge = jest.spyOn(Date, 'now');
    await rendre(<Suivi />);
    expect(gps.getCurrentPositionAsync).toHaveBeenCalledTimes(1);

    horloge.mockReturnValue(debut);
    await changerEtat('background');
    horloge.mockReturnValue(debut + 5 * 60 * 1000);
    await changerEtat('active');
    expect(gps.getCurrentPositionAsync).toHaveBeenCalledTimes(1);

    await changerEtat('background');
    horloge.mockReturnValue(debut + 5 * 60 * 1000 + ABSENCE_AVANT_RELECTURE_MS);
    await changerEtat('active');
    expect(gps.getCurrentPositionAsync).toHaveBeenCalledTimes(2);
  });

  it('commune choisie à la main ou autorisation absente : aucune lecture', async () => {
    usePreferences.setState({ zone: ABOBO });
    await rendre(<Suivi />);
    expect(gps.getForegroundPermissionsAsync).not.toHaveBeenCalled();

    usePreferences.setState({ zone: COCODY });
    gps.getForegroundPermissionsAsync.mockResolvedValue(autorisation('denied'));
    await rendre(<Suivi />);
    expect(gps.getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(useSession.getState().position).toBeNull();
  });
});

describe('Ligne « Distances depuis le centre… » (Accueil)', () => {
  it('position connue et utilisée : rien', async () => {
    useSession.setState({ position: { latitude: 5.35, longitude: -3.99 } });
    await rendre(<OrigineDistances />);
    expect(screen.queryByTestId('origine-distances')).toBeNull();
  });

  it('autorisation jamais demandée : la ligne, puis « Me localiser » demande l’autorisation et lit la position', async () => {
    gps.getForegroundPermissionsAsync.mockResolvedValue(autorisation('undetermined'));
    await rendre(<OrigineDistances />);
    expect(await screen.findByText('Distances depuis le centre de Cocody.')).toBeTruthy();

    gps.requestForegroundPermissionsAsync.mockResolvedValue(autorisation('granted'));
    await fireEvent.press(screen.getByRole('button', { name: 'Me localiser' }));
    expect(gps.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(useSession.getState().position).toEqual({ latitude: 5.35, longitude: -3.99 });
  });

  it('commune choisie à la main : « d’Abobo », et la position trouvée repasse la zone en « position »', async () => {
    usePreferences.setState({ zone: ABOBO });
    useSession.setState({ position: { latitude: 5.35, longitude: -3.99 } });
    await rendre(<OrigineDistances />);
    expect(screen.getByText('Distances depuis le centre d’Abobo.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Me localiser' }));
    expect(usePreferences.getState().zone?.source).toBe('position');
    expect(screen.queryByTestId('origine-distances')).toBeNull();
  });

  it('refus définitif (Android ne propose plus la question) : ouvre les réglages, puis lit la position au retour', async () => {
    const reglages = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    gps.getForegroundPermissionsAsync.mockResolvedValue(autorisation('denied', false));
    await rendre(<OrigineDistances />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Me localiser' }));
    expect(reglages).toHaveBeenCalledTimes(1);
    expect(gps.requestForegroundPermissionsAsync).not.toHaveBeenCalled();

    // Autorisation donnée dans les réglages : au retour, la position est lue sans nouvel appui.
    gps.getForegroundPermissionsAsync.mockResolvedValue(autorisation('granted'));
    await changerEtat('active');
    expect(useSession.getState().position).toEqual({ latitude: 5.35, longitude: -3.99 });
  });

  it('cible de 48 dp : 24 à l’œil, 24 de débord', async () => {
    gps.getForegroundPermissionsAsync.mockResolvedValue(autorisation('denied'));
    await rendre(<OrigineDistances />);
    const bouton = await screen.findByRole('button', { name: 'Me localiser' });
    expect(bouton.props.hitSlop).toEqual({ top: 12, bottom: 12 });
  });
});
